/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { QueryCtx } from "@/convex/_generated/server";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import {
  CHECK_IN_COUNT_SHARDS,
  checkInCountShard,
  readCheckInCounts,
} from "@/convex/lib/checkInCounts";
import type { CheckInCounts } from "@/convex/lib/checkInCounts";
import {
  insertAdmin,
  insertEvent,
  insertHelper,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { hasAnyTicketCheckIn } from "@/shared/check-in-sessions";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const PARTICIPANTS = 40;

async function setUp() {
  const t = convexTest(schema, modules);

  const fixture = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const admin = await insertAdmin(ctx, org._id);
    const helper = await insertHelper(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });
    const registrations = [];

    for (let index = 0; index < PARTICIPANTS; index += 1) {
      registrations.push(await insertRegistration(ctx, { event, name: `P${index}` }));
    }

    return { org, admin, helper, event, registrations };
  });

  return {
    t,
    ...fixture,
    asAdmin: t.withIdentity({ subject: fixture.admin.user.subject }),
    asHelper: t.withIdentity({ subject: fixture.helper.user.subject }),
  };
}

/** Count Check-ins from the Tickets themselves: what the stored counts must always equal. */
async function countedFromTickets(
  ctx: QueryCtx,
  event: Pick<Doc<"events">, "_id" | "checkInSessions">,
): Promise<CheckInCounts> {
  const tickets = await ctx.db
    .query("tickets")
    .withIndex("by_event", (q) => q.eq("eventId", event._id))
    .take(PARTICIPANTS + 1);

  const sessionCheckedInCounts = Object.fromEntries(
    event.checkInSessions.map((session) => [
      session.id,
      tickets.filter((ticket) => Object.hasOwn(ticket.checkIns, session.id)).length,
    ]),
  );

  return {
    checkedInCount: tickets.filter((ticket) => hasAnyTicketCheckIn(ticket.checkIns)).length,
    sessionCheckedInCounts,
  };
}

async function storedAndCounted(t: TestConvexApp, eventId: Id<"events">) {
  return await t.run(async (ctx) => {
    const event = await ctx.db.get("events", eventId);

    if (!event) throw new Error("Event missing");

    return {
      stored: await readCheckInCounts(ctx, event._id),
      counted: await countedFromTickets(ctx, event),
    };
  });
}

test("Check-ins spread over shards, never write the Event, and stay exact through undo, session edits and Registration deletes", async () => {
  const { t, event, registrations, asAdmin, asHelper } = await setUp();
  const session1 = event.activeCheckInSessionId;

  const session2 = await asAdmin.mutation(api.events.checkInSessions.create, {
    eventId: event._id,
    name: "Day 2",
  });

  const before = await t.run(async (ctx) => await ctx.db.get("events", event._id));

  for (const { ticket } of registrations) {
    await asHelper.mutation(api.tickets.checkInByTicketId, {
      eventId: event._id,
      ticketId: ticket._id,
    });
  }

  for (const { registration } of registrations.slice(0, 15)) {
    await asAdmin.mutation(api.registrations.update, {
      registrationId: registration._id,
      sessionCheckIns: { [session1]: true, [session2]: true },
    });
  }

  expect(await t.run(async (ctx) => await ctx.db.get("events", event._id))).toEqual(before);

  const shards = await t.run(async (ctx) =>
    (
      await ctx.db
        .query("eventCheckInCounts")
        .withIndex("by_event_and_shard", (q) => q.eq("eventId", event._id))
        .take(CHECK_IN_COUNT_SHARDS + 1)
    ).map((row) => row.shard),
  );

  expect(shards.length).toBeGreaterThan(1);
  expect(shards.length).toBeLessThanOrEqual(CHECK_IN_COUNT_SHARDS);

  let counts = await storedAndCounted(t, event._id);

  expect(counts.stored).toEqual({
    checkedInCount: PARTICIPANTS,
    sessionCheckedInCounts: { [session1]: PARTICIPANTS, [session2]: 15 },
  });
  expect(counts.stored).toEqual(counts.counted);

  for (const { ticket } of registrations.slice(10, 20)) {
    await asHelper.mutation(api.tickets.undoCheckIn, { ticketId: ticket._id });
  }

  await asAdmin.mutation(api.registrations.remove, {
    registrationId: itemAt(registrations, 0).registration._id,
  });
  await asAdmin.mutation(api.registrations.removeMany, {
    registrationIds: registrations.slice(5, 25).map(({ registration }) => registration._id),
  });

  counts = await storedAndCounted(t, event._id);

  expect(counts.stored).toEqual(counts.counted);
  expect(counts.stored.checkedInCount).toBe(PARTICIPANTS - 21);
  expect(await asHelper.query(api.events.queries.checkInCounts, { eventId: event._id })).toEqual(
    counts.stored,
  );

  await asAdmin.mutation(api.events.checkInSessions.remove, {
    eventId: event._id,
    sessionId: session2,
    expectedCheckedInCount: counts.stored.sessionCheckedInCounts[session2] ?? 0,
  });

  counts = await storedAndCounted(t, event._id);

  expect(counts.stored).toEqual(counts.counted);
  expect(Object.keys(counts.stored.sessionCheckedInCounts)).toEqual([session1]);

  const leftover = await t.run(async (ctx) =>
    (
      await ctx.db
        .query("eventCheckInCounts")
        .withIndex("by_event_and_shard", (q) => q.eq("eventId", event._id))
        .take(CHECK_IN_COUNT_SHARDS + 1)
    ).filter((row) => Object.hasOwn(row.sessionCheckedInCounts, session2)),
  );

  expect(leftover).toEqual([]);
});

test("an Event whose Check-in counts were stored on it before sharding keeps them exact, and no query returns the stored base", async () => {
  const { t, event, registrations, admin, asAdmin } = await setUp();
  const sessionId = event.activeCheckInSessionId;
  const [legacyFirst, legacySecond, fresh] = registrations;

  if (!legacyFirst || !legacySecond || !fresh) throw new Error("Missing registrations");

  await t.run(async (ctx) => {
    for (const { ticket } of [legacyFirst, legacySecond]) {
      await ctx.db.patch("tickets", ticket._id, {
        checkIns: { [sessionId]: { at: 1000, by: admin.membership._id } },
        hasCheckIn: true,
      });
    }

    await ctx.db.patch("events", event._id, {
      checkedInCount: 2,
      checkInSessions: [{ id: sessionId, name: "Session 1", checkedInCount: 2 }],
    });
  });

  expect((await storedAndCounted(t, event._id)).stored.checkedInCount).toBe(2);

  await asAdmin.mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: fresh.ticket._id,
  });
  await asAdmin.mutation(api.tickets.undoCheckIn, { ticketId: legacyFirst.ticket._id });
  await asAdmin.mutation(api.registrations.remove, {
    registrationId: legacySecond.registration._id,
  });

  const counts = await storedAndCounted(t, event._id);

  expect(counts.stored).toEqual(counts.counted);
  expect(counts.stored).toEqual({
    checkedInCount: 1,
    sessionCheckedInCounts: { [sessionId]: 1 },
  });

  const [listed, page, fetched] = await Promise.all([
    asAdmin.query(api.events.queries.listForOrg, {}),
    asAdmin.query(api.events.queries.listPage, {
      order: "desc",
      paginationOpts: { numItems: 10, cursor: null },
    }),
    asAdmin.query(api.events.queries.getById, { eventId: event._id }),
  ]);

  const listedEvent = itemAt(listed.rows, 0);

  expect("checkedInCount" in listedEvent).toBe(false);
  expect("checkedInCount" in itemAt(listedEvent.checkInSessions, 0)).toBe(false);
  expect(itemAt(page.page, 0).checkedInCount).toBe(1);
  expect("checkedInCount" in itemAt(itemAt(page.page, 0).checkInSessions, 0)).toBe(false);
  expect(fetched && "checkedInCount" in fetched).toBe(false);
  expect(fetched && "checkedInCount" in itemAt(fetched.checkInSessions, 0)).toBe(false);
});

test("deleting an Event deletes its Check-in count shards", async () => {
  const { t, event, registrations, asAdmin } = await setUp();

  for (const { ticket } of registrations.slice(0, 10)) {
    await asAdmin.mutation(api.tickets.checkInByTicketId, {
      eventId: event._id,
      ticketId: ticket._id,
    });
  }

  await asAdmin.mutation(api.events.lifecycle.remove, { eventId: event._id });
  await t.finishAllScheduledFunctions(() => {});

  expect(await t.run(async (ctx) => await ctx.db.query("eventCheckInCounts").first())).toBeNull();
});

test("a Ticket's Check-in count shard is stable and in range", async () => {
  const { registrations } = await setUp();

  for (const { ticket } of registrations) {
    const shard = checkInCountShard(ticket._id);

    expect(shard).toBe(checkInCountShard(ticket._id));
    expect(shard).toBeGreaterThanOrEqual(0);
    expect(shard).toBeLessThan(CHECK_IN_COUNT_SHARDS);
  }
});

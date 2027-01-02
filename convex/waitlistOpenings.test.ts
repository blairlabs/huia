/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { holdSeat, releaseSeat } from "@/convex/checkouts/seatHold";
import { addRegistrationCounts } from "@/convex/lib/registrationCounts";
import { personIndexFields } from "@/convex/lib/tablePages";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  joinWaitlistVerified,
  registerVerified,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { NOTIFICATION_BATCH_LIMIT, queueNotificationBatch } from "@/convex/waitlist";
import { tellWaitlistOfOpening } from "@/convex/lib/waitlistEmails";
import { confirmRegistration } from "@/convex/lib/registrations";
import {
  conflictingWrites,
  recordDatabaseAccess,
  runMutationHandler,
} from "@/convex/test/occ.testHelper";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob([
  "./**/*.ts",
  "./**/*.tsx",
  "!./**/*.test.ts",
  "!./**/*.test.tsx",
]);

const MINUTE = 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("APP_URL", "https://tickets.example.com");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** Seeds an open Event whose only seat is held by a Checkout, with `emails` on its Waitlist in that order. */
async function seedFullEvent(emails: readonly string[]) {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open", capacity: 1 });
    const entryIds: Id<"waitlistEntries">[] = [];

    for (const email of emails) entryIds.push(await insertEntry(ctx, event._id, email));

    await addRegistrationCounts(ctx, event._id, { waitlistCount: emails.length });
    await holdSeat(ctx, event._id);

    return { event, entryIds, identity: { subject: user.subject } };
  });

  return { t, ...seeded };
}

async function insertEntry(
  ctx: Parameters<Parameters<TestConvexApp["run"]>[0]>[0],
  eventId: Id<"events">,
  email: string,
) {
  return await ctx.db.insert("waitlistEntries", {
    eventId,
    name: email,
    email,
    ...personIndexFields(email, email),
    updatedAt: Date.now(),
  });
}

/** Runs every job that is due now, leaving jobs scheduled for later. */
async function runDueJobs(t: TestConvexApp): Promise<void> {
  await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1));
}

async function pass(t: TestConvexApp, ms: number): Promise<void> {
  vi.advanceTimersByTime(ms);
  await runDueJobs(t);
}

async function openSeat(t: TestConvexApp, event: Doc<"events">): Promise<void> {
  await t.run(async (ctx) => await releaseSeat(ctx, event._id));
  await runDueJobs(t);
}

async function takeSeat(t: TestConvexApp, event: Doc<"events">): Promise<void> {
  await t.run(async (ctx) => await holdSeat(ctx, event._id));
  await runDueJobs(t);
}

/** Returns the address of every waitlist email sent so far, in order. */
async function emailed(t: TestConvexApp): Promise<string[]> {
  return await t.run(async (ctx) =>
    (await ctx.db.query("devOutbox").take(500))
      .filter((email) => /^(?:A spot has opened|Registration is open) for/u.test(email.subject))
      .map((email) => /<(.+)>$/u.exec(email.to)?.[1] ?? email.to),
  );
}

async function countSweeps(t: TestConvexApp, state: "pending" | "success"): Promise<number> {
  return await t.run(
    async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").take(500)).filter(
        (job) => job.state.kind === state && job.name.endsWith("queueNotificationBatch"),
      ).length,
  );
}

async function setToldAt(t: TestConvexApp, entryId: Id<"waitlistEntries">, notifiedAt: number) {
  await t.run(async (ctx) => await ctx.db.patch("waitlistEntries", entryId, { notifiedAt }));
}

const ANA = "ana@example.com";
const BEN = "ben@example.com";
const CAM = "cam@example.com";

test("everyone still waiting is told again when another seat opens later", async () => {
  const { t, event, identity } = await seedFullEvent([ANA, BEN]);

  await openSeat(t, event);

  expect(await emailed(t)).toEqual([ANA, BEN]);

  const { registrationId } = await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana",
    attendeeEmail: ANA,
    answers: {},
  });

  await pass(t, 61 * MINUTE);

  expect(await emailed(t)).toEqual([ANA, BEN]);

  await t.withIdentity(identity).mutation(api.registrations.remove, { registrationId });
  await runDueJobs(t);

  expect(await emailed(t)).toEqual([ANA, BEN, BEN]);
});

test("many seats opening within an hour send one email each and leave one follow-up", async () => {
  const { t, event } = await seedFullEvent([ANA, BEN]);

  for (let opening = 0; opening < 5; opening += 1) {
    await openSeat(t, event);
    await takeSeat(t, event);
    await pass(t, 5 * MINUTE);
  }

  expect(await emailed(t)).toEqual([ANA, BEN]);
  expect(await countSweeps(t, "pending")).toBe(1);
});

test("a seat that opened inside someone's hour and is still free when it ends is told to them once", async () => {
  const { t, event } = await seedFullEvent([ANA]);

  await openSeat(t, event);
  await takeSeat(t, event);
  await pass(t, 20 * MINUTE);
  await openSeat(t, event);
  await pass(t, 39 * MINUTE);

  expect(await emailed(t)).toEqual([ANA]);

  await pass(t, 2 * MINUTE);

  expect(await emailed(t)).toEqual([ANA, ANA]);

  await pass(t, 180 * MINUTE);

  expect(await emailed(t)).toEqual([ANA, ANA]);
  expect(await countSweeps(t, "pending")).toBe(0);
});

test("a seat that stays free is not told to anyone twice", async () => {
  const { t, event } = await seedFullEvent([ANA]);

  await openSeat(t, event);

  expect(await countSweeps(t, "pending")).toBe(0);

  await pass(t, 180 * MINUTE);

  expect(await emailed(t)).toEqual([ANA]);
});

test("a seat that opened inside someone's hour but has gone when it ends is not told to them", async () => {
  const { t, event } = await seedFullEvent([ANA]);

  await openSeat(t, event);
  await takeSeat(t, event);
  await pass(t, 20 * MINUTE);
  await openSeat(t, event);
  await pass(t, 10 * MINUTE);
  await takeSeat(t, event);
  await pass(t, 60 * MINUTE);

  expect(await emailed(t)).toEqual([ANA]);
});

test("someone who gets a Ticket or leaves the Waitlist inside their hour is not told when it ends", async () => {
  const { t, event, entryIds, identity } = await seedFullEvent([ANA, BEN, CAM]);

  await openSeat(t, event);
  await takeSeat(t, event);
  await pass(t, 20 * MINUTE);
  await t.withIdentity(identity).mutation(api.events.edit.update, {
    eventId: event._id,
    capacity: 3,
  });
  await runDueJobs(t);
  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ana",
    attendeeEmail: ANA,
    answers: {},
  });
  await t.withIdentity(identity).mutation(api.waitlist.remove, { entryId: itemAt(entryIds, 1) });
  await pass(t, 60 * MINUTE);

  expect(await emailed(t)).toEqual([ANA, BEN, CAM, CAM]);
});

test("a follow-up does not tell people who were told after the seat opened", async () => {
  const { t, event, entryIds } = await seedFullEvent([ANA, BEN, CAM]);

  await setToldAt(t, itemAt(entryIds, 0), Date.now() - MINUTE / 2);
  await setToldAt(t, itemAt(entryIds, 1), Date.now() - 1000);
  await openSeat(t, event);
  await pass(t, 59 * MINUTE + 40 * 1000);

  expect(await emailed(t)).toEqual([CAM, ANA]);

  await pass(t, 2 * MINUTE);

  expect(await emailed(t)).toEqual([CAM, ANA, BEN]);
  expect(await countSweeps(t, "pending")).toBe(0);
});

test("an email that fails does not count as told, or hold back the people behind it", async () => {
  const { t, event, entryIds } = await seedFullEvent([ANA, BEN]);

  const suppressionId = await t.run(
    async (ctx) =>
      await ctx.db.insert("emailSuppressions", { address: ANA, reason: "hard_bounce" }),
  );

  await openSeat(t, event);
  await takeSeat(t, event);

  const failed = await t.run(
    async (ctx) => await ctx.db.get("waitlistEntries", itemAt(entryIds, 0)),
  );

  expect(await emailed(t)).toEqual([BEN]);
  expect(failed?.notificationFailure).toEqual({ reason: "email-suppressed-bounce" });
  expect(failed?.notifiedAt).toBeUndefined();

  await t.run(async (ctx) => await ctx.db.delete("emailSuppressions", suppressionId));
  await pass(t, 5 * MINUTE);
  await openSeat(t, event);

  expect(await emailed(t)).toEqual([BEN, ANA]);
});

test("a Waitlist longer than one batch is told once each at every opening", async () => {
  const people = Array.from(
    { length: NOTIFICATION_BATCH_LIMIT + 3 },
    (_, index) => `person-${index}@example.com`,
  );

  const { t, event } = await seedFullEvent(people);

  await openSeat(t, event);
  await takeSeat(t, event);
  await pass(t, 61 * MINUTE);
  await openSeat(t, event);

  expect((await emailed(t)).toSorted()).toEqual([...people, ...people].toSorted());
});

test("a follow-up does not re-queue a suppressed entry from the same opening, even after a newer opening replaces an earlier follow-up", async () => {
  const { t, event, entryIds, identity } = await seedFullEvent([ANA, BEN]);
  const anaId = itemAt(entryIds, 0);
  const benId = itemAt(entryIds, 1);

  await t.run(async (ctx) => {
    await ctx.db.insert("emailSuppressions", { address: ANA, reason: "complaint" });
  });
  await setToldAt(t, anaId, Date.now() - 59 * MINUTE - 30 * 1000);
  await setToldAt(t, benId, Date.now() - 30 * MINUTE);

  await openSeat(t, event);
  expect(await emailed(t)).toEqual([]);

  await pass(t, 45 * 1000);
  await t.withIdentity(identity).mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "open",
    status: "closed",
  });
  await t.withIdentity(identity).mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "closed",
    status: "open",
  });
  await runDueJobs(t);

  const failedAfterReopen = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", anaId));

  expect(failedAfterReopen?.notificationFailure).toEqual({
    reason: "email-suppressed-complaint",
  });

  await pass(t, 31 * MINUTE);

  const afterFollowUp = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", anaId));

  expect(await emailed(t)).toEqual([BEN]);
  expect(afterFollowUp?.updatedAt).toBe(failedAfterReopen?.updatedAt);
});

test("a follow-up and already-queued batch use the latest opening's reason when registration closes and reopens", async () => {
  const { t, event, entryIds, identity } = await seedFullEvent([ANA]);

  await setToldAt(t, itemAt(entryIds, 0), Date.now() - 90 * MINUTE);
  await t.run(async (ctx) => await releaseSeat(ctx, event._id));
  await t.mutation(internal.waitlist.queueNotificationBatch, {
    eventId: event._id,
    reason: "spot-opened",
  });

  await t.withIdentity(identity).mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "open",
    status: "closed",
  });
  await t.withIdentity(identity).mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "closed",
    status: "open",
  });
  await runDueJobs(t);

  const subjects = await t.run(async (ctx) =>
    (await ctx.db.query("devOutbox").take(10)).map((email) => email.subject),
  );

  expect(subjects).toEqual([`Registration is open for ${event.name}`]);
});

test("a superseded follow-up continuation stops once a newer opening runs", async () => {
  const { t, event, entryIds } = await seedFullEvent([ANA]);
  const anaId = itemAt(entryIds, 0);

  await openSeat(t, event);
  await t.run(async (ctx) => {
    await ctx.db.insert("emailSuppressions", { address: ANA, reason: "complaint" });
  });
  await pass(t, 61 * MINUTE);
  await takeSeat(t, event);

  const staleOpenedAt = Date.now() - 5 * MINUTE;

  await openSeat(t, event);

  const failed = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", anaId));

  expect(failed?.notificationFailure).toEqual({ reason: "email-suppressed-complaint" });

  await pass(t, MINUTE);
  await t.mutation(internal.waitlist.queueNotificationBatch, {
    eventId: event._id,
    reason: "spot-opened",
    toldAfter: staleOpenedAt - 60 * MINUTE,
    forOpenedAt: staleOpenedAt,
  });
  await runDueJobs(t);

  const afterStaleContinuation = await t.run(
    async (ctx) => await ctx.db.get("waitlistEntries", anaId),
  );

  expect(afterStaleContinuation?.updatedAt).toBe(failed?.updatedAt);
});

test("an address edit after a spot opening keeps its registration-opened subject", async () => {
  const { t, event, entryIds, identity } = await seedFullEvent([ANA]);

  await openSeat(t, event);
  await pass(t, MINUTE);
  await t.withIdentity(identity).mutation(api.waitlist.update, {
    entryId: itemAt(entryIds, 0),
    email: BEN,
  });
  await runDueJobs(t);

  const subjects = await t.run(async (ctx) =>
    (await ctx.db.query("devOutbox").take(10)).map((email) => email.subject),
  );

  expect(subjects).toEqual([
    `A spot has opened for ${event.name}`,
    `Registration is open for ${event.name}`,
  ]);
});

test("a seat taken before the email goes out leaves the person told when they last were", async () => {
  const { t, event, entryIds } = await seedFullEvent([ANA]);
  const lastTold = Date.now() - 90 * MINUTE;

  await setToldAt(t, itemAt(entryIds, 0), lastTold);
  await t.run(async (ctx) => await releaseSeat(ctx, event._id));
  await t.mutation(internal.waitlist.queueNotificationBatch, {
    eventId: event._id,
    reason: "spot-opened",
  });
  await takeSeat(t, event);

  const entry = await t.run(
    async (ctx) => await ctx.db.get("waitlistEntries", itemAt(entryIds, 0)),
  );

  expect(await emailed(t)).toEqual([]);
  expect(entry?.notificationQueuedAt).toBeUndefined();
  expect(entry?.notifiedAt).toBe(lastTold);
});

test("joining again does not restart someone's hour", async () => {
  const { t, event } = await seedFullEvent([ANA]);

  await openSeat(t, event);
  await takeSeat(t, event);

  const joined = await joinWaitlistVerified(t, {
    eventSlug: event.slug,
    name: "Ana",
    email: ANA,
  });

  await openSeat(t, event);

  expect(joined.alreadyJoined).toBe(true);
  expect(await emailed(t)).toEqual([ANA]);

  await pass(t, 61 * MINUTE);

  expect(await emailed(t)).toEqual([ANA, ANA]);
});

test("a seat that opened while the Event was closed is told when it reopens", async () => {
  const { t, event, identity } = await seedFullEvent([ANA]);
  const asAdmin = t.withIdentity(identity);

  await openSeat(t, event);
  await takeSeat(t, event);
  await pass(t, 61 * MINUTE);
  await asAdmin.mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "open",
    status: "closed",
  });
  await openSeat(t, event);

  expect(await emailed(t)).toEqual([ANA]);

  const reopened = await asAdmin.mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "closed",
    status: "open",
  });

  await runDueJobs(t);

  expect(reopened.emailsQueued).toBe(1);
  expect(await emailed(t)).toEqual([ANA, ANA]);
});

test("deleting an Event deletes its record of when it last opened", async () => {
  const { t, event } = await seedFullEvent([ANA]);

  await openSeat(t, event);
  await t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: event._id });

  expect(await t.run(async (ctx) => await ctx.db.query("waitlistOpenings").take(5))).toEqual([]);
});

test("people told seconds apart share a follow-up", async () => {
  const emails = [ANA, BEN, CAM, "dee@example.com", "eli@example.com"];
  const { t, event, entryIds } = await seedFullEvent(emails);

  for (const [index, entryId] of entryIds.entries()) {
    await setToldAt(t, entryId, Date.now() - MINUTE / 2 + index * 1000);
  }

  await openSeat(t, event);
  await pass(t, 59 * MINUTE + 29 * 1000);

  for (let second = 0; second < 10; second += 1) await pass(t, 1000);
  await pass(t, MINUTE);

  expect(await emailed(t)).toEqual(emails);
  expect(await countSweeps(t, "success")).toBe(3);
});

test("telling the Waitlist does not make a Registration retry", async () => {
  const { t, event } = await seedFullEvent([ANA]);

  const registering = await t.run(async (ctx) => {
    await releaseSeat(ctx, event._id);
    const recording = recordDatabaseAccess(ctx);

    await confirmRegistration(recording.ctx, {
      event,
      name: "Ben",
      email: BEN,
      fieldValues: {},
    });

    await addRegistrationCounts(ctx, event._id, { registeredCount: -1 });

    return recording.access;
  });

  const telling = await t.run(async (ctx) => {
    const recording = recordDatabaseAccess(ctx);

    await tellWaitlistOfOpening(recording.ctx, event, "spot-opened");
    await runMutationHandler(queueNotificationBatch, recording.ctx, {
      eventId: event._id,
      reason: "spot-opened",
    });

    return recording.access;
  });

  expect(telling.writes.map((write) => write.table).toSorted()).toEqual([
    "waitlistEntries",
    "waitlistOpenings",
  ]);
  expect(conflictingWrites(registering, telling)).toEqual([]);
});

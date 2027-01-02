/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import type { PaginationResult } from "convex/server";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import { addRegistrationCounts } from "@/convex/lib/registrationCounts";
import { personIndexFields } from "@/convex/lib/tablePages";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
  joinWaitlistVerified,
  registerVerified,
} from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

async function setUp(t: TestConvexApp) {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id });
    const admin = await insertAdmin(ctx, org._id);

    return { event, admin };
  });
}

async function readAllPages<T>(
  fetchPage: (cursor: string | null) => Promise<PaginationResult<T>>,
): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | null = null;

  for (;;) {
    const result = await fetchPage(cursor);
    expect(result.page.length).toBeLessThanOrEqual(TABLE_PAGE_SIZE);
    rows.push(...result.page);

    if (result.isDone) return rows;
    cursor = result.continueCursor;
  }
}

function pageOf(cursor: string | null) {
  return { numItems: TABLE_PAGE_SIZE, cursor };
}

test("every Registration of an Event is reachable one page at a time", async () => {
  const t = convexTest(schema, modules);
  const { event, admin } = await setUp(t);
  const total = 2 * TABLE_PAGE_SIZE + 20;

  const registrationIds = await t.run(async (ctx) => {
    const ids = [];

    for (let index = 0; index < total; index += 1) {
      ids.push((await insertRegistration(ctx, { event })).registration._id);
    }

    return ids;
  });

  const client = t.withIdentity({ subject: admin.user.subject });

  const rows = await readAllPages((cursor) =>
    client.query(api.registrations.listPage, {
      eventId: event._id,
      sort: "registered",
      order: "desc",
      paginationOpts: pageOf(cursor),
    }),
  );

  expect(rows.map((row) => row._id)).toEqual(registrationIds.toReversed());
  expect(rows.every((row) => row.ticket?.registrationId === row._id)).toBe(true);
});

test("Name sorts Registrations case-insensitively in both directions across pages", async () => {
  const t = convexTest(schema, modules);
  const { event, admin } = await setUp(t);

  const names = Array.from({ length: 60 }, (_, index) => {
    const name = `participant ${String(index).padStart(2, "0")}`;

    return index % 2 === 0 ? name.toUpperCase() : name;
  });

  await t.run(async (ctx) => {
    for (const name of names.toReversed()) await insertRegistration(ctx, { event, name });
  });

  const client = t.withIdentity({ subject: admin.user.subject });

  for (const order of ["asc", "desc"] as const) {
    const rows = await readAllPages((cursor) =>
      client.query(api.registrations.listPage, {
        eventId: event._id,
        sort: "name",
        order,
        paginationOpts: pageOf(cursor),
      }),
    );

    expect(rows.map((row) => row.attendeeName)).toEqual(
      order === "asc" ? names : names.toReversed(),
    );
  }

  const byEmail = await readAllPages((cursor) =>
    client.query(api.registrations.listPage, {
      eventId: event._id,
      sort: "email",
      order: "asc",
      paginationOpts: pageOf(cursor),
    }),
  );

  const emails = byEmail.map((row) => row.attendeeEmail);
  expect(emails).toEqual(emails.toSorted());
});

test("the check-in filter returns every matching Participant across pages", async () => {
  const t = convexTest(schema, modules);
  const { event, admin } = await setUp(t);

  const checkedInIds = await t.run(async (ctx) => {
    const ids = [];

    for (let index = 0; index < 120; index += 1) {
      const { registration, ticket } = await insertRegistration(ctx, { event });

      if (index % 3 === 0) {
        await ctx.db.patch("tickets", ticket._id, {
          checkIns: {
            [event.activeCheckInSessionId]: { at: index, by: admin.membership._id },
          },
          hasCheckIn: true,
        });
        ids.push(registration._id);
      }
    }

    return ids;
  });

  const client = t.withIdentity({ subject: admin.user.subject });

  const checkedIn = await readAllPages((cursor) =>
    client.query(api.registrations.listPage, {
      eventId: event._id,
      sort: "registered",
      order: "asc",
      checkIn: "checked-in",
      paginationOpts: pageOf(cursor),
    }),
  );

  const notCheckedIn = await readAllPages((cursor) =>
    client.query(api.registrations.listPage, {
      eventId: event._id,
      sort: "registered",
      order: "desc",
      checkIn: "not-checked-in",
      paginationOpts: pageOf(cursor),
    }),
  );

  expect(checkedIn.map((row) => row._id)).toEqual(checkedInIds);
  expect(checkedIn.every((row) => row.ticket?.hasCheckIn === true)).toBe(true);
  expect(notCheckedIn).toHaveLength(120 - checkedInIds.length);
  expect(notCheckedIn.every((row) => row.ticket?.hasCheckIn === false)).toBe(true);

  await expect(
    client.query(api.registrations.listPage, {
      eventId: event._id,
      sort: "name",
      order: "asc",
      checkIn: "checked-in",
      paginationOpts: pageOf(null),
    }),
  ).rejects.toThrow("Only Registered can sort while filtering by check-in");
});

test("search finds Participants and Waitlist entries past the first page", async () => {
  const t = convexTest(schema, modules);
  const { event, admin } = await setUp(t);

  await t.run(async (ctx) => {
    await insertRegistration(ctx, { event, name: "Zelda Fitzgerald", email: "zf@example.com" });

    for (let index = 0; index < 80; index += 1) {
      await insertRegistration(ctx, { event, name: `Filler ${index}` });
      await insertWaitlistEntry(ctx, event, `Filler ${index}`, `filler-${index}@example.com`);
    }

    await insertWaitlistEntry(ctx, event, "Ada Lovelace", "countess@example.com");
  });

  const client = t.withIdentity({ subject: admin.user.subject });
  const paginationOpts = pageOf(null);

  const byName = await client.query(api.registrations.searchPage, {
    eventId: event._id,
    term: "Zelda",
    paginationOpts,
  });

  const byEmail = await client.query(api.waitlist.searchPage, {
    eventId: event._id,
    term: "countess",
    paginationOpts,
  });

  expect(byName.page.map((row) => row.attendeeName)).toEqual(["Zelda Fitzgerald"]);
  expect(byName.page[0]?.ticket?.registrationId).toBe(byName.page[0]?._id);
  expect(byEmail.page.map((row) => row.name)).toEqual(["Ada Lovelace"]);
});

test("Waitlist entries sort by Name, Email and Joined across pages", async () => {
  const t = convexTest(schema, modules);
  const { event, admin } = await setUp(t);

  const names = Array.from(
    { length: 70 },
    (_, index) => `Person ${String(index).padStart(2, "0")}`,
  );

  await t.run(async (ctx) => {
    for (const [index, name] of names.toReversed().entries()) {
      await insertWaitlistEntry(
        ctx,
        event,
        index % 2 ? name.toLowerCase() : name,
        `${index}@x.com`,
      );
    }
  });

  const client = t.withIdentity({ subject: admin.user.subject });

  const read = (sort: "name" | "email" | "joined", order: "asc" | "desc") =>
    readAllPages((cursor) =>
      client.query(api.waitlist.listPage, {
        eventId: event._id,
        sort,
        order,
        paginationOpts: pageOf(cursor),
      }),
    );

  const byName = await read("name", "asc");
  expect(byName.map((row) => row.name.toLowerCase())).toEqual(names.map((n) => n.toLowerCase()));

  const byNameDesc = await read("name", "desc");
  expect(byNameDesc.map((row) => row._id)).toEqual(byName.map((row) => row._id).toReversed());

  const byEmail = await read("email", "desc");
  const emails = byEmail.map((row) => row.email);
  expect(emails).toEqual(emails.toSorted().toReversed());

  const byJoined = await read("joined", "asc");
  expect(byJoined.map((row) => row._creationTime)).toEqual(
    byJoined.map((row) => row._creationTime).toSorted((a, b) => a - b),
  );
});

test("a full last page reports the end, and deletes before the cursor hide no later rows", async () => {
  const t = convexTest(schema, modules);
  const { event, admin } = await setUp(t);

  const entryIds = await t.run(async (ctx) => {
    const ids = [];

    for (let index = 0; index < 150; index += 1) {
      ids.push(await insertWaitlistEntry(ctx, event, `Entry ${index}`, `e${index}@x.com`));
    }

    return ids;
  });

  const client = t.withIdentity({ subject: admin.user.subject });

  const page = (cursor: string | null) =>
    client.query(api.waitlist.listPage, {
      eventId: event._id,
      sort: "joined",
      order: "asc",
      paginationOpts: pageOf(cursor),
    });

  const first = await page(null);
  const second = await page(first.continueCursor);

  await t.run(async (ctx) => {
    for (const id of entryIds.slice(0, 50)) await ctx.db.delete("waitlistEntries", id);
  });

  const secondAfterDeletes = await page(first.continueCursor);
  expect(secondAfterDeletes.page.map((row) => row._id)).toEqual(entryIds.slice(50, 100));
  expect(secondAfterDeletes.isDone).toBe(false);

  const third = await page(second.continueCursor);
  expect(third.page.map((row) => row._id)).toEqual(entryIds.slice(100, 150));
  expect(third.isDone).toBe(true);
});

test("a full last page of the check-in filter reports the end", async () => {
  const t = convexTest(schema, modules);
  const { event, admin } = await setUp(t);

  await t.run(async (ctx) => {
    for (let index = 0; index < TABLE_PAGE_SIZE + 3; index += 1) {
      const { ticket } = await insertRegistration(ctx, { event });

      if (index < TABLE_PAGE_SIZE) {
        await ctx.db.patch("tickets", ticket._id, {
          checkIns: {
            [event.activeCheckInSessionId]: { at: index, by: admin.membership._id },
          },
          hasCheckIn: true,
        });
      }
    }
  });

  const checkedIn = await t
    .withIdentity({ subject: admin.user.subject })
    .query(api.registrations.listPage, {
      eventId: event._id,
      sort: "registered",
      order: "desc",
      checkIn: "checked-in",
      paginationOpts: pageOf(null),
    });

  expect(checkedIn.page).toHaveLength(TABLE_PAGE_SIZE);
  expect(checkedIn.isDone).toBe(true);
});

test("a page larger than 50 rows is refused", async () => {
  const t = convexTest(schema, modules);
  const { event, admin } = await setUp(t);
  const client = t.withIdentity({ subject: admin.user.subject });
  const paginationOpts = { numItems: TABLE_PAGE_SIZE + 1, cursor: null };

  await expect(
    client.query(api.registrations.listPage, {
      eventId: event._id,
      sort: "registered",
      order: "desc",
      paginationOpts,
    }),
  ).rejects.toThrow("Cannot load more than 50 rows at once");
  await expect(
    client.query(api.registrations.searchPage, { eventId: event._id, term: "a", paginationOpts }),
  ).rejects.toThrow("Cannot load more than 50 rows at once");
  await expect(
    client.query(api.waitlist.listPage, {
      eventId: event._id,
      sort: "joined",
      order: "desc",
      paginationOpts,
    }),
  ).rejects.toThrow("Cannot load more than 50 rows at once");
  await expect(
    client.query(api.waitlist.searchPage, { eventId: event._id, term: "a", paginationOpts }),
  ).rejects.toThrow("Cannot load more than 50 rows at once");
});

test("register, edit and import keep a Registration's sort key and search text current", async () => {
  const t = convexTest(schema, modules);
  const { event, admin } = await setUp(t);
  const client = t.withIdentity({ subject: admin.user.subject });

  const { registrationId } = await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Mary Shelley",
    attendeeEmail: "mary@example.com",
    answers: {},
  });

  const registration = () =>
    t.run(async (ctx) => await ctx.db.get("registrations", registrationId));

  expect(await registration()).toMatchObject({
    nameSortKey: "mary shelley",
    searchText: "Mary Shelley mary@example.com",
  });

  await client.mutation(api.registrations.update, {
    registrationId,
    attendeeName: "Mary W. Shelley",
    attendeeEmail: "mws@example.com",
    answers: {},
    checkedIn: false,
  });

  expect(await registration()).toMatchObject({
    nameSortKey: "mary w. shelley",
    searchText: "Mary W. Shelley mws@example.com",
  });

  await client.mutation(api.registrations.importBatch, {
    eventId: event._id,
    rows: [
      { rowNumber: 1, attendeeName: "MARY SHELLEY", attendeeEmail: "mws@example.com", answers: {} },
      {
        rowNumber: 2,
        attendeeName: "Percy Shelley",
        attendeeEmail: "percy@example.com",
        answers: {},
      },
    ],
    sendConfirmationEmails: false,
  });

  expect(await registration()).toMatchObject({
    nameSortKey: "mary shelley",
    searchText: "MARY SHELLEY mws@example.com",
  });

  const imported = await t.run(
    async (ctx) =>
      await ctx.db
        .query("registrations")
        .withIndex("by_event_and_email", (q) =>
          q.eq("eventId", event._id).eq("attendeeEmail", "percy@example.com"),
        )
        .unique(),
  );

  expect(imported).toMatchObject({
    nameSortKey: "percy shelley",
    searchText: "Percy Shelley percy@example.com",
  });
});

test("join, edit and import keep a Waitlist entry's sort key and search text current", async () => {
  const t = convexTest(schema, modules);
  const { event, admin } = await setUp(t);

  const full = await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { capacity: 1 });
    await addRegistrationCounts(ctx, event._id, { registeredCount: 1 });

    return event;
  });

  const client = t.withIdentity({ subject: admin.user.subject });

  const { entryId } = await joinWaitlistVerified(t, {
    eventSlug: full.slug,
    name: "Grace Hopper",
    email: "grace@example.com",
  });

  const entry = () => t.run(async (ctx) => await ctx.db.get("waitlistEntries", entryId));

  expect(await entry()).toMatchObject({
    nameSortKey: "grace hopper",
    searchText: "Grace Hopper grace@example.com",
  });

  await client.mutation(api.waitlist.update, {
    entryId,
    name: "Rear Admiral Hopper",
    email: "admiral@example.com",
  });

  expect(await entry()).toMatchObject({
    nameSortKey: "rear admiral hopper",
    searchText: "Rear Admiral Hopper admiral@example.com",
  });

  await client.mutation(api.waitlist.importBatch, {
    eventId: event._id,
    rows: [{ rowNumber: 1, name: "Alan Turing", email: "alan@example.com" }],
  });

  const imported = await t.run(
    async (ctx) =>
      await ctx.db
        .query("waitlistEntries")
        .withIndex("by_event_and_email", (q) =>
          q.eq("eventId", event._id).eq("email", "alan@example.com"),
        )
        .unique(),
  );

  expect(imported).toMatchObject({
    nameSortKey: "alan turing",
    searchText: "Alan Turing alan@example.com",
  });
});

async function insertWaitlistEntry(
  ctx: Parameters<Parameters<TestConvexApp["run"]>[0]>[0],
  event: Doc<"events">,
  name: string,
  email: string,
) {
  return await ctx.db.insert("waitlistEntries", {
    eventId: event._id,
    name,
    email,
    ...personIndexFields(name, email),
    updatedAt: Date.now(),
  });
}

test("a Registration list cursor that is unreadable or from another view starts at the first page", async () => {
  const t = convexTest(schema, modules);
  const { event, admin } = await setUp(t);

  await t.run(async (ctx) => {
    for (let index = 0; index < TABLE_PAGE_SIZE + 5; index += 1) {
      await insertRegistration(ctx, { event });
    }
  });

  const client = t.withIdentity({ subject: admin.user.subject });

  const page = async (sort: "registered" | "name", cursor: string | null) =>
    await client.query(api.registrations.listPage, {
      eventId: event._id,
      sort,
      order: "asc",
      paginationOpts: pageOf(cursor),
    });

  const first = await page("registered", null);
  const byName = await page("name", null);

  for (const cursor of ["huia-reg-v1:{not json", 'huia-reg-v1:["a"]', byName.continueCursor]) {
    expect((await page("registered", cursor)).page.map((row) => row._id)).toEqual(
      first.page.map((row) => row._id),
    );
  }
});

/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertHelper,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const paginationOpts = { numItems: 20, cursor: null };

async function auditFixture() {
  const app = convexTest(schema, modules);

  const fixture = await app.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const admin = await insertAdmin(ctx, org._id);
    const helper = await insertHelper(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id });
    const { registration, ticket } = await insertRegistration(ctx, { event });

    return { admin, helper, event, registration, ticket };
  });

  return {
    app,
    event: fixture.event,
    registration: fixture.registration,
    ticket: fixture.ticket,
    admin: app.withIdentity({ subject: fixture.admin.user.subject }),
    helper: app.withIdentity({ subject: fixture.helper.user.subject }),
    helperMembership: fixture.helper.membership,
    helperEmail: fixture.helper.user.email,
  };
}

test("the Audit Log preserves a Helper's Check-in and its reversal after Access is revoked", async () => {
  const { app, admin, helper, event, ticket, registration, helperMembership, helperEmail } =
    await auditFixture();

  const checkIn = { eventId: event._id, ticketId: ticket._id };

  await helper.mutation(api.tickets.checkInByTicketId, checkIn);
  await helper.mutation(api.tickets.checkInByTicketId, checkIn);
  await helper.mutation(api.tickets.undoCheckIn, { ticketId: ticket._id });
  await admin.mutation(api.memberships.revoke, { membershipId: helperMembership._id });
  await app.run(async (ctx) => await ctx.db.delete("events", event._id));

  const query = {
    filters: { order: "asc" as const, term: registration._id },
    paginationOpts,
  };

  const result = await admin.query(api.auditLog.listPage, query);

  expect(result.page.map(({ action }) => action)).toEqual(["Checked in ticket", "Undid check-in"]);
  expect(result.page[0]).toMatchObject({
    actorName: helperEmail,
    actorRole: "helper",
    eventName: event.name,
    targets: [
      {
        id: ticket._id,
        label: registration.attendeeName,
        changes: [{ field: "Check-in", before: "not-checked-in", after: "checked-in" }],
      },
    ],
  });
  expect(JSON.stringify(result.page)).not.toContain(ticket.accessToken);
  expect(JSON.stringify(result.page)).not.toContain(ticket.totpSecret);
  await expect(helper.query(api.auditLog.listPage, query)).rejects.toThrow("do not have access");
});

test("editing only check-in in the registration form records the ticket change", async () => {
  const { admin, registration, ticket } = await auditFixture();

  const args = {
    registrationId: registration._id,
    attendeeName: registration.attendeeName,
    attendeeEmail: registration.attendeeEmail,
    answers: {},
    checkedIn: true,
  };

  await admin.mutation(api.registrations.update, args);
  await admin.mutation(api.registrations.update, {
    ...args,
    attendeeName: "New name",
    checkedIn: false,
  });

  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { order: "asc", term: registration._id },
    paginationOpts,
  });

  expect(page).toHaveLength(2);
  expect(page[0]?.targets).toMatchObject([
    { id: ticket._id, changes: [{ field: "Check-in", after: "checked-in" }] },
  ]);
  expect(page[1]?.targets).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: registration._id }),
      expect.objectContaining({ id: ticket._id }),
    ]),
  );
});

test("a bulk import appends each successful batch to one entry and finds later records by ID", async () => {
  const { admin, helper, app, event } = await auditFixture();

  const operationId = await admin.mutation(api.auditLog.beginOperation, { batches: 2 });

  for (const name of ["Avery", "Blake"]) {
    await admin.mutation(api.waitlist.importBatch, {
      eventId: event._id,
      auditBatchId: operationId,
      rows: [{ rowNumber: 1, name, email: `${name.toLowerCase()}@example.com` }],
    });
  }

  const result = await admin.query(api.auditLog.listPage, {
    filters: { order: "desc" },
    paginationOpts,
  });

  expect(result.page).toHaveLength(1);

  const entry = result.page[0];

  if (!entry) throw new Error("Expected an audit entry");

  const details = await admin.query(api.auditLog.listTargets, {
    entryId: entry._id,
    paginationOpts,
  });

  expect(details.page.map(({ target }) => target.label)).toEqual(["Avery", "Blake"]);

  const record = await app.run(
    async (ctx) =>
      await ctx.db
        .query("waitlistEntries")
        .withIndex("by_event_and_email", (q) =>
          q.eq("eventId", event._id).eq("email", "blake@example.com"),
        )
        .unique(),
  );

  const search = await admin.query(api.auditLog.listPage, {
    filters: { order: "desc", term: record?._id, from: entry._creationTime },
    paginationOpts,
  });

  expect(search.page.map(({ _id }) => _id)).toEqual([entry._id]);
  await expect(
    helper.query(api.auditLog.listTargets, { entryId: entry._id, paginationOpts }),
  ).rejects.toThrow("do not have permission");
});

test("date filters apply to searched entries and an Audit Log export requires an Admin", async () => {
  const { admin, helper } = await auditFixture();

  await expect(
    helper.mutation(api.auditLog.exportPage, { filters: { order: "desc" }, paginationOpts }),
  ).rejects.toThrow("do not have permission");
  await admin.mutation(api.auditLog.exportPage, {
    filters: { order: "desc" },
    exportId: await admin.mutation(api.auditLog.beginOperation, {}),
    paginationOpts,
  });

  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { order: "desc" },
    paginationOpts,
  });

  const entry = page[0];

  if (!entry) throw new Error("Expected an audit entry");

  const included = await admin.query(api.auditLog.listPage, {
    filters: { term: "Prepared", from: entry._creationTime, order: "desc" },
    paginationOpts,
  });

  const excluded = await admin.query(api.auditLog.listPage, {
    filters: { term: "Prepared", until: entry._creationTime, order: "desc" },
    paginationOpts,
  });

  expect(included.page.map(({ action }) => action)).toEqual(["Prepared audit log CSV"]);
  expect(excluded.page).toEqual([]);
});

test("a grouped badge request keeps distinct changes and a single exact record match", async () => {
  const { admin, event, registration } = await auditFixture();

  const args = {
    eventId: event._id,
    registrationIds: [registration._id],
    output: "print" as const,
    auditBatchId: await admin.mutation(api.auditLog.beginOperation, { batches: 2 }),
  };

  await admin.mutation(api.badges.recordBadgeBatch, args);
  await admin.mutation(api.badges.recordBadgeBatch, args);

  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { order: "desc", term: registration._id },
    paginationOpts,
  });

  expect(page).toHaveLength(1);

  const [entry] = page;

  if (!entry) throw new Error("Expected a grouped entry");

  const targets = await admin.query(api.auditLog.listTargets, {
    entryId: entry._id,
    paginationOpts,
  });

  expect(new Set(targets.page.map(({ _id }) => _id)).size).toBe(2);
  await expect(admin.mutation(api.badges.recordBadgeBatch, args)).rejects.toThrow(
    "Audit operation is unavailable",
  );
});

test("preparing multiple CSV pages records one export and omits raw email changes", async () => {
  const { admin, app, event, registration } = await auditFixture();

  await admin.mutation(api.registrations.update, {
    registrationId: registration._id,
    attendeeName: registration.attendeeName,
    attendeeEmail: "changed@example.com",
    checkedIn: false,
    answers: {},
  });

  await app.run(async (ctx) => await insertRegistration(ctx, { event }));

  const args = {
    eventId: event._id,
    exportId: await admin.mutation(api.auditLog.beginOperation, {}),
    paginationOpts: { numItems: 1, cursor: null },
  };

  const prepared = await admin.mutation(api.registrations.exportPage, args);

  expect(prepared.page).toHaveLength(1);
  await admin.mutation(api.registrations.exportPage, {
    ...args,
    paginationOpts: { numItems: 10, cursor: prepared.continueCursor },
  });
  await expect(admin.mutation(api.registrations.exportPage, args)).rejects.toThrow(
    "Audit operation is unavailable",
  );

  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { order: "asc", event: event._id },
    paginationOpts,
  });

  expect(page.map(({ action }) => action)).toEqual([
    "Edited registration",
    "Prepared participants CSV",
  ]);
  expect(page[0]?.targets[0]?.changes).toEqual([{ field: "Email" }]);
  expect(JSON.stringify(page)).not.toContain("changed@example.com");
});

test("the audit CSV uses the same text matching and excludes new entries across pages", async () => {
  const { admin, event, registration } = await auditFixture();

  for (const name of ["Avery", "Blake"]) {
    await admin.mutation(api.registrations.update, {
      registrationId: registration._id,
      attendeeName: name,
      attendeeEmail: registration.attendeeEmail,
      checkedIn: false,
      answers: {},
    });
  }

  const filters = { term: "edited registration", order: "desc" as const };
  const query = await admin.query(api.auditLog.listPage, { filters, paginationOpts });
  const exportArgs = { filters, exportId: await admin.mutation(api.auditLog.beginOperation, {}) };

  const first = await admin.mutation(api.auditLog.exportPage, {
    ...exportArgs,
    paginationOpts: { numItems: 1, cursor: null },
  });

  await admin.mutation(api.registrations.update, {
    registrationId: registration._id,
    attendeeName: "Casey",
    attendeeEmail: registration.attendeeEmail,
    checkedIn: false,
    answers: {},
  });

  const second = await admin.mutation(api.auditLog.exportPage, {
    ...exportArgs,
    paginationOpts: { numItems: 1, cursor: first.continueCursor },
  });

  expect([...first.page, ...second.page].map(({ _id }) => _id)).toEqual(
    query.page.map(({ _id }) => _id),
  );

  const remaining = second.isDone
    ? []
    : (
        await admin.mutation(api.auditLog.exportPage, {
          ...exportArgs,
          paginationOpts: { numItems: 10, cursor: second.continueCursor },
        })
      ).page;

  expect(remaining).toEqual([]);

  await admin.mutation(api.registrations.exportByIds, {
    eventId: event._id,
    registrationIds: [registration._id],
    exportId: await admin.mutation(api.auditLog.beginOperation, { batches: 1 }),
  });

  const lookup = await admin.query(api.auditLog.listPage, {
    filters: {
      term: registration._id,
      action: "Prepared selected participants CSV",
      order: "desc",
    },
    paginationOpts,
  });

  expect(lookup.page[0]?.details).toEqual([{ field: "Scope", after: "Selected records" }]);
});

test("a large event duplication keeps child details out of the ledger row", async () => {
  const { admin, app, event } = await auditFixture();

  await app.run(async (ctx) => {
    for (let index = 0; index < 22; index += 1) {
      await ctx.db.insert("discountCodes", {
        eventId: event._id,
        code: `COPY${index}`,
        type: "percent",
        value: 10,
        usedCount: 0,
        active: true,
        updatedAt: Date.now(),
      });
    }
  });

  await admin.mutation(api.events.edit.duplicate, { eventId: event._id, name: "Copied event" });

  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { action: "Duplicated event", order: "desc" },
    paginationOpts,
  });

  const [entry] = page;

  if (!entry) throw new Error("Expected an event duplication entry");

  const targets = await admin.query(api.auditLog.listTargets, {
    entryId: entry._id,
    paginationOpts,
  });

  expect(entry.paginatedTargets).toBe(true);
  expect(entry.targets).toEqual([]);
  expect(targets.page).toHaveLength(20);
  expect(targets.isDone).toBe(false);
});

test("a closed operation cannot attach a later action to its ledger entry", async () => {
  const { admin, event, registration } = await auditFixture();
  const auditBatchId = await admin.mutation(api.auditLog.beginOperation, { batches: 2 });

  const args = {
    eventId: event._id,
    registrationIds: [registration._id],
    output: "print" as const,
    auditBatchId,
  };

  await admin.mutation(api.badges.recordBadgeBatch, args);
  await admin.mutation(api.auditLog.finishOperation, { operationId: auditBatchId });
  await expect(admin.mutation(api.badges.recordBadgeBatch, args)).rejects.toThrow(
    "Audit operation is unavailable",
  );
});

test("an audit CSV snapshot excludes targets and record links appended after it starts", async () => {
  const { admin, app, event, registration } = await auditFixture();

  const other = await app.run(
    async (ctx) => (await insertRegistration(ctx, { event })).registration,
  );

  const auditBatchId = await admin.mutation(api.auditLog.beginOperation, { batches: 2 });
  const args = { eventId: event._id, output: "print" as const, auditBatchId };

  await admin.mutation(api.badges.recordBadgeBatch, {
    ...args,
    registrationIds: [registration._id],
  });

  const exportId = await admin.mutation(api.auditLog.beginOperation, {});

  const exported = await admin.mutation(api.auditLog.exportPage, {
    exportId,
    filters: { order: "desc" },
    paginationOpts,
  });

  const [entry] = exported.page;
  const exactExportId = await admin.mutation(api.auditLog.beginOperation, {});

  if (!entry) throw new Error("Expected a grouped entry in the snapshot");

  await admin.mutation(api.badges.recordBadgeBatch, { ...args, registrationIds: [other._id] });

  const targets = await admin.query(api.auditLog.listTargets, {
    entryId: entry._id,
    snapshotAt: exported.snapshotAt,
    paginationOpts,
  });

  const lookupExport = await admin.mutation(api.auditLog.exportPage, {
    filters: { order: "desc", term: other._id },
    exportId: exactExportId,
    paginationOpts,
  });

  expect(targets.page.map(({ target }) => target.id)).toEqual([registration._id]);
  expect(lookupExport.page).toEqual([]);
});

test("export metadata preserves deleted events and ignores foreign actors", async () => {
  const { admin, app, event, registration } = await auditFixture();

  const outsider = await app.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const actor = await insertHelper(ctx, org._id);

    await ctx.db.patch("users", actor.user._id, { name: "Foreign person" });

    return actor.user._id;
  });

  await admin.mutation(api.badges.recordBadgeBatch, {
    eventId: event._id,
    output: "test",
    registrationIds: [registration._id],
  });
  await app.run(async (ctx) => await ctx.db.delete("events", event._id));
  await admin.mutation(api.auditLog.exportPage, {
    exportId: await admin.mutation(api.auditLog.beginOperation, {}),
    filters: { order: "desc", actor: outsider, event: event._id },
    paginationOpts,
  });

  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { action: "Prepared audit log CSV", event: event._id, order: "desc" },
    paginationOpts,
  });

  expect(page[0]?.eventName).toBe(event.name);
  expect(page[0]?.details).toEqual([
    { field: "Scope", after: "All matching records" },
    { field: "Event filter", after: event.name },
  ]);
});

test("an audit export continuation requires the server operation", async () => {
  const { admin, event, registration } = await auditFixture();

  await admin.mutation(api.badges.recordBadgeBatch, {
    eventId: event._id,
    output: "test",
    registrationIds: [registration._id],
  });

  const exportId = await admin.mutation(api.auditLog.beginOperation, {});
  const filters = { order: "desc" as const };

  const result = await admin.mutation(api.auditLog.exportPage, {
    exportId,
    filters,
    paginationOpts: { numItems: 1, cursor: null },
  });

  await expect(
    admin.mutation(api.auditLog.exportPage, {
      filters,
      paginationOpts: { numItems: 1, cursor: result.continueCursor },
    }),
  ).rejects.toThrow("Audit export requires an operation");
});

test("operation cleanup removes abandoned handles and preserves the audit ledger", async () => {
  const { app, admin, event, registration } = await auditFixture();
  const auditBatchId = await admin.mutation(api.auditLog.beginOperation, { batches: 5 });

  await admin.mutation(api.badges.recordBadgeBatch, {
    eventId: event._id,
    registrationIds: [registration._id],
    output: "print",
    auditBatchId,
  });

  vi.useFakeTimers();

  try {
    vi.setSystemTime(Date.now() + 25 * 60 * 60_000);
    await app.mutation(internal.auditLog.sweepExpiredOperations, {});
  } finally {
    vi.useRealTimers();
  }

  const remainingOperation = await app.run(
    async (ctx) => await ctx.db.get("auditLogOperations", auditBatchId),
  );

  expect(remainingOperation).toBeNull();

  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { order: "desc" },
    paginationOpts,
  });

  expect(page.map(({ action }) => action)).toEqual(["Requested badge printing"]);
});

test("opposite discount changes cannot be appended to the same operation", async () => {
  const { app, admin, event } = await auditFixture();

  const discountCodeId = await app.run(
    async (ctx) =>
      await ctx.db.insert("discountCodes", {
        eventId: event._id,
        code: "SWITCH",
        type: "percent",
        value: 10,
        usedCount: 0,
        active: false,
        updatedAt: Date.now(),
      }),
  );

  const auditBatchId = await admin.mutation(api.auditLog.beginOperation, { batches: 2 });
  const args = { auditBatchId, discountCodeIds: [discountCodeId] };

  await admin.mutation(api.discountCodes.setActiveMany, { ...args, active: true });
  await expect(
    admin.mutation(api.discountCodes.setActiveMany, { ...args, active: false }),
  ).rejects.toThrow("Audit operation does not match this action");

  const discount = await app.run(async (ctx) => await ctx.db.get("discountCodes", discountCodeId));

  expect(discount?.active).toBe(true);
});

/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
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

  for (const name of ["Avery", "Blake"]) {
    await admin.mutation(api.waitlist.importBatch, {
      eventId: event._id,
      auditBatchId: "one-import",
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

  expect(details.page.map(({ label }) => label)).toEqual(["Avery", "Blake"]);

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

  await expect(helper.mutation(api.auditLog.recordAuditExport, {})).rejects.toThrow(
    "do not have permission",
  );
  await admin.mutation(api.auditLog.recordAuditExport, {});

  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { order: "desc" },
    paginationOpts,
  });

  const entry = page[0];

  if (!entry) throw new Error("Expected an audit entry");

  const included = await admin.query(api.auditLog.listPage, {
    filters: { term: "Exported", from: entry._creationTime, order: "desc" },
    paginationOpts,
  });

  const excluded = await admin.query(api.auditLog.listPage, {
    filters: { term: "Exported", until: entry._creationTime, order: "desc" },
    paginationOpts,
  });

  expect(included.page.map(({ action }) => action)).toEqual(["Exported audit log CSV"]);
  expect(excluded.page).toEqual([]);
});

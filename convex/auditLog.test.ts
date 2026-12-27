/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test, vi } from "vite-plus/test";
import { captureLogLines } from "@/convex/lib/log.testHelper";
import { api, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import { registerBetterAuth } from "@/convex/test/betterAuth.testHelper";
import {
  insertAdmin,
  insertEvent,
  insertHelper,
  insertOrganization,
  insertRegistration,
} from "@/convex/test/huiaFixtures.testHelper";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const authModules = import.meta.glob("./betterAuth/**/*.ts");
const paginationOpts = { numItems: 20, cursor: null };

async function auditFixture(
  transactionLimits?: NonNullable<Parameters<typeof convexTest>[2]>["transactionLimits"],
) {
  const app = convexTest(schema, modules, { transactionLimits });

  registerBetterAuth(app, authModules);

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

async function insertDiscountCodes(
  app: Awaited<ReturnType<typeof auditFixture>>["app"],
  eventId: Awaited<ReturnType<typeof auditFixture>>["event"]["_id"],
  codes: string[],
) {
  return await app.run(
    async (ctx) =>
      await Promise.all(
        codes.map((code) =>
          ctx.db.insert("discountCodes", {
            eventId,
            code,
            type: "percent",
            value: 10,
            usedCount: 0,
            active: false,
            updatedAt: Date.now(),
          }),
        ),
      ),
  );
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

async function insertParticipantFields(
  app: Awaited<ReturnType<typeof auditFixture>>["app"],
  eventId: Id<"events">,
  fields: (Pick<Doc<"participantFields">, "label"> &
    Partial<Pick<Doc<"participantFields">, "type">>)[],
) {
  return await app.run(
    async (ctx) =>
      await Promise.all(
        fields.map(({ label, type = "text" }, order) =>
          ctx.db.insert("participantFields", {
            eventId,
            key: `field-${order}`,
            label,
            type,
            required: false,
            order,
            answerCount: 0,
            optionAnswerCounts: {},
            optionsRevision: 0,
            updatedAt: Date.now(),
          }),
        ),
      ),
  );
}

function textAnswer(
  labelSnapshot: string,
  value: string | null,
): Doc<"registrations">["fieldValues"][string] {
  return { labelSnapshot, typeSnapshot: "text", value };
}

async function registrationAuditChanges(
  admin: Awaited<ReturnType<typeof auditFixture>>["admin"],
  registrationId: Id<"registrations">,
) {
  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { order: "desc", term: registrationId },
    paginationOpts,
  });

  const entry = page[0];

  if (!entry) throw new Error("Expected an audit entry");

  const targets = entry.paginatedTargets
    ? (
        await admin.query(api.auditLog.listTargets, { entryId: entry._id, paginationOpts })
      ).page.map(({ target }) => target)
    : entry.targets;

  return targets.find(({ id }) => id === registrationId)?.changes;
}

test("editing answers logs one masked Answer row per changed Participant Field beside the name and email rows", async () => {
  const { app, admin, event, registration } = await auditFixture();

  const [dietaryId, shirtId, notesId] = await insertParticipantFields(app, event._id, [
    { label: "Dietary needs" },
    { label: "T-shirt size" },
    { label: "Notes" },
  ]);

  if (!dietaryId || !shirtId || !notesId) throw new Error("Expected Participant Fields");

  await app.run(
    async (ctx) =>
      await ctx.db.patch("registrations", registration._id, {
        fieldValues: {
          [dietaryId]: textAnswer("Dietary needs", "Vegetarian"),
          [shirtId]: textAnswer("T-shirt size", null),
          [notesId]: textAnswer("Old notes label", "Arrives late"),
        },
      }),
  );

  await admin.mutation(api.registrations.update, {
    registrationId: registration._id,
    attendeeName: "New name",
    attendeeEmail: "new-email@example.com",
    answers: { [dietaryId]: "", [shirtId]: "Large", [notesId]: "Arrives late" },
  });

  expect(await registrationAuditChanges(admin, registration._id)).toEqual([
    { field: "Name", before: registration.attendeeName, after: "New name" },
    { field: "Email" },
    { field: "Answer: Dietary needs", before: "Set" },
    { field: "Answer: T-shirt size", after: "Set" },
  ]);
});

test("an import upsert logs changed answers and keeps Participant Fields that share a label apart", async () => {
  const { app, admin, event, registration } = await auditFixture();

  const [firstId, secondId] = await insertParticipantFields(app, event._id, [
    { label: "Size" },
    { label: "Size" },
  ]);

  if (!firstId || !secondId) throw new Error("Expected Participant Fields");

  await app.run(
    async (ctx) =>
      await ctx.db.patch("registrations", registration._id, {
        fieldValues: {
          [firstId]: textAnswer("Size", "S"),
          [secondId]: textAnswer("Size", "M"),
        },
      }),
  );

  const result = await admin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    rows: [
      {
        rowNumber: 1,
        attendeeName: registration.attendeeName,
        attendeeEmail: registration.attendeeEmail,
        answers: { [firstId]: "XS", [secondId]: "L" },
      },
    ],
    sendConfirmationEmails: false,
  });

  expect(result.failed).toEqual([]);
  expect(await registrationAuditChanges(admin, registration._id)).toEqual([
    { field: "Answer: Size", before: "Set", after: "Changed" },
    { field: "Answer: Size (2)", before: "Set", after: "Changed" },
  ]);
});

test("an import by registration ID logs the answers it set, changed and cleared, and no others", async () => {
  const { app, admin, event, registration } = await auditFixture();

  const fields = await insertParticipantFields(app, event._id, [
    { label: "Dietary needs" },
    { label: "T-shirt size" },
    { label: "Notes" },
    { label: "Mobile", type: "phone" },
    { label: "Photos", type: "checkbox" },
    { label: "Team" },
  ]);

  const [dietaryId, shirtId, notesId, phoneId, photosId, teamId] = fields;

  if (!dietaryId || !shirtId || !notesId || !phoneId || !photosId || !teamId) {
    throw new Error("Expected Participant Fields");
  }

  await app.run(
    async (ctx) =>
      await ctx.db.patch("registrations", registration._id, {
        fieldValues: {
          [dietaryId]: textAnswer("Dietary needs", "Vegetarian"),
          [shirtId]: textAnswer("T-shirt size", "M"),
          [notesId]: textAnswer("Notes", "Arrives late"),
          [phoneId]: {
            labelSnapshot: "Mobile",
            typeSnapshot: "phone",
            value: { country: "NZ", e164: "+64211234567" },
          },
          [teamId]: textAnswer("Team", "Blue"),
        },
      }),
  );

  const result = await admin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: [
      {
        rowNumber: 2,
        registrationId: registration._id,
        answers: {
          [dietaryId]: "",
          [shirtId]: "L",
          [notesId]: "Arrives late",
          [phoneId]: "021 123 4567",
          [photosId]: false,
        },
      },
    ],
  });

  expect(result).toEqual({ imported: 1, failed: [] });

  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { order: "desc" },
    paginationOpts,
  });

  expect(page).toHaveLength(1);
  expect(page[0]).toMatchObject({
    action: "Updated registration answers",
    eventId: event._id,
    targets: [{ id: registration._id, label: registration.attendeeName }],
  });
  expect(await registrationAuditChanges(admin, registration._id)).toEqual([
    { field: "Answer: Dietary needs", before: "Set" },
    { field: "Answer: Photos", after: "Set" },
    { field: "Answer: T-shirt size", before: "Set", after: "Changed" },
  ]);
});

test("an import by registration ID reads each registration at most twice", async () => {
  const rows = 10;
  const answer = "x".repeat(2000);

  /** A Registration is larger than its answer, so reading each one three times passes this limit. */
  const { app, admin, event } = await auditFixture({ bytesRead: rows * answer.length * 3 });

  const notesId = itemAt(await insertParticipantFields(app, event._id, [{ label: "Notes" }]), 0);

  const registrationIds = await app.run(async (ctx) => {
    const ids: Id<"registrations">[] = [];

    for (let person = 0; person < rows; person += 1) {
      const { registration } = await insertRegistration(ctx, {
        event,
        fieldValues: { [notesId]: textAnswer("Notes", answer) },
      });

      ids.push(registration._id);
    }

    return ids;
  });

  const result = await admin.mutation(api.registrations.importByRegistrationId, {
    eventId: event._id,
    rows: registrationIds.map((registrationId, index) => ({
      rowNumber: index + 2,
      registrationId,
      answers: { [notesId]: "y".repeat(answer.length) },
    })),
  });

  expect(result).toEqual({ imported: rows, failed: [] });
});

test("an explicit No on a checkbox answer logs its own Answer row apart from unset", async () => {
  const { app, admin, event, registration } = await auditFixture();

  const [parkingId, photosId] = await insertParticipantFields(app, event._id, [
    { label: "Parking", type: "checkbox" },
    { label: "Photos", type: "checkbox" },
  ]);

  if (!photosId || !parkingId) throw new Error("Expected Participant Fields");

  const base = {
    registrationId: registration._id,
    attendeeName: registration.attendeeName,
    attendeeEmail: registration.attendeeEmail,
  };

  await admin.mutation(api.registrations.update, {
    ...base,
    answers: { [photosId]: false, [parkingId]: false },
  });

  expect(await registrationAuditChanges(admin, registration._id)).toEqual([
    { field: "Answer: Parking", after: "Set" },
    { field: "Answer: Photos", after: "Set" },
  ]);

  await admin.mutation(api.registrations.update, {
    ...base,
    answers: { [photosId]: true, [parkingId]: null },
  });

  expect(await registrationAuditChanges(admin, registration._id)).toEqual([
    { field: "Answer: Parking", before: "Set" },
    { field: "Answer: Photos", before: "Set", after: "Changed" },
  ]);
});

test("re-saving the same phone number with a different stored country logs no Answer row", async () => {
  const { app, admin, event, registration } = await auditFixture();

  const [phoneId] = await insertParticipantFields(app, event._id, [
    { label: "Mobile", type: "phone" },
  ]);

  if (!phoneId) throw new Error("Expected a Participant Field");

  await app.run(
    async (ctx) =>
      await ctx.db.patch("registrations", registration._id, {
        fieldValues: {
          [phoneId]: {
            labelSnapshot: "Mobile",
            typeSnapshot: "phone",
            value: { country: "AU", e164: "+64211234567" },
          },
        },
      }),
  );

  await admin.mutation(api.registrations.update, {
    registrationId: registration._id,
    attendeeName: "New name",
    attendeeEmail: registration.attendeeEmail,
    answers: { [phoneId]: { country: "NZ", text: "021 123 4567" } },
  });

  expect(await registrationAuditChanges(admin, registration._id)).toEqual([
    { field: "Name", before: registration.attendeeName, after: "New name" },
  ]);
});

test("importing a new registration with answers logs one masked answers row", async () => {
  const { app, admin, event } = await auditFixture();
  const [dietaryId] = await insertParticipantFields(app, event._id, [{ label: "Dietary needs" }]);

  if (!dietaryId) throw new Error("Expected a Participant Field");

  await admin.mutation(api.registrations.importBatch, {
    eventId: event._id,
    rows: [
      {
        rowNumber: 1,
        attendeeName: "Avery",
        attendeeEmail: "avery@example.com",
        answers: { [dietaryId]: "Vegan" },
      },
    ],
    sendConfirmationEmails: false,
  });

  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { order: "desc" },
    paginationOpts,
  });

  const changes = page[0]?.targets.find(({ label }) => label === "Avery")?.changes;

  expect(changes).toContainEqual({ field: "Participant field answers", after: "Set" });
  expect(changes?.some(({ field }) => field.startsWith("Answer: "))).toBe(false);
});

test("a bulk import appends each batch to one entry, finds later records by ID, and ends with its last batch", async () => {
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
  await expect(
    admin.mutation(api.waitlist.importBatch, {
      eventId: event._id,
      auditBatchId: operationId,
      rows: [{ rowNumber: 1, name: "Cara", email: "cara@example.com" }],
    }),
  ).rejects.toThrow("Audit operation is unavailable");
});

test("date filters apply to searched entries and the audit log requires an admin", async () => {
  const { admin, helper, registration } = await auditFixture();

  await admin.mutation(api.registrations.update, {
    registrationId: registration._id,
    attendeeName: "Avery",
    attendeeEmail: registration.attendeeEmail,
    checkedIn: false,
    answers: {},
  });

  await expect(
    helper.query(api.auditLog.listPage, { filters: { order: "desc" }, paginationOpts }),
  ).rejects.toThrow("do not have");

  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { order: "desc" },
    paginationOpts,
  });

  const entry = page[0];

  if (!entry) throw new Error("Expected an audit entry");

  const included = await admin.query(api.auditLog.listPage, {
    filters: { term: "Edited", from: entry._creationTime, order: "desc" },
    paginationOpts,
  });

  const excluded = await admin.query(api.auditLog.listPage, {
    filters: { term: "Edited", until: entry._creationTime, order: "desc" },
    paginationOpts,
  });

  expect(included.page.map(({ action }) => action)).toEqual(["Edited registration"]);
  expect(excluded.page).toEqual([]);
});

test("reading, exporting and printing records leaves the audit log untouched", async () => {
  const { admin, event, registration } = await auditFixture();

  await admin.mutation(api.registrations.update, {
    registrationId: registration._id,
    attendeeName: registration.attendeeName,
    attendeeEmail: "changed@example.com",
    checkedIn: false,
    answers: {},
  });

  await admin.query(api.registrations.exportPage, { eventId: event._id, paginationOpts });
  await admin.query(api.registrations.exportByIds, {
    eventId: event._id,
    registrationIds: [registration._id],
  });
  await admin.query(api.registrations.badgePage, { eventId: event._id, paginationOpts });
  await admin.query(api.waitlist.exportPage, { eventId: event._id, paginationOpts });
  await admin.query(api.payments.exportPage, { eventId: event._id, paginationOpts });
  await admin.query(api.memberships.exportPage, { paginationOpts });
  await admin.query(api.badges.getBadgeForCheckIn, {
    eventId: event._id,
    registrationId: registration._id,
  });

  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { order: "asc" },
    paginationOpts,
  });

  expect(page.map(({ action }) => action)).toEqual(["Edited registration"]);
  expect(page[0]?.targets[0]?.changes).toEqual([{ field: "Email" }]);
  expect(JSON.stringify(page)).not.toContain("changed@example.com");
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
  const { admin, app, event } = await auditFixture();
  const discountCodeId = itemAt(await insertDiscountCodes(app, event._id, ["CLOSED"]), 0);
  const auditBatchId = await admin.mutation(api.auditLog.beginOperation, { batches: 2 });
  const args = { auditBatchId, discountCodeIds: [discountCodeId], active: true };

  await admin.mutation(api.discountCodes.setActiveMany, args);
  await admin.mutation(api.auditLog.finishOperation, { operationId: auditBatchId });
  await expect(admin.mutation(api.discountCodes.setActiveMany, args)).rejects.toThrow(
    "Audit operation is unavailable",
  );
});

test("operation cleanup removes abandoned handles and preserves the audit ledger", async () => {
  const { app, admin, event } = await auditFixture();
  const discountCodeId = itemAt(await insertDiscountCodes(app, event._id, ["ABANDONED"]), 0);
  const auditBatchId = await admin.mutation(api.auditLog.beginOperation, { batches: 5 });

  await admin.mutation(api.discountCodes.setActiveMany, {
    auditBatchId,
    discountCodeIds: [discountCodeId],
    active: true,
  });

  vi.useFakeTimers();

  const logs = captureLogLines();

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
  expect(logs()).toEqual([
    { level: "info", message: "Deleted expired audit operations", operationsDeleted: 1 },
  ]);

  const { page } = await admin.query(api.auditLog.listPage, {
    filters: { order: "desc" },
    paginationOpts,
  });

  expect(page.map(({ action }) => action)).toEqual(["Enabled discount codes"]);

  const matches = await admin.query(api.auditLog.listPage, {
    filters: { order: "desc", term: discountCodeId },
    paginationOpts,
  });

  expect(matches.page).toHaveLength(1);

  const targets = await admin.query(api.auditLog.listTargets, {
    entryId: itemAt(matches.page, 0)._id,
    paginationOpts,
  });

  expect(targets.page.map(({ target }) => target.label)).toEqual(["ABANDONED"]);
});

test("opposite discount changes cannot be appended to the same operation", async () => {
  const { app, admin, event } = await auditFixture();

  const discountCodeId = itemAt(await insertDiscountCodes(app, event._id, ["SWITCH"]), 0);

  const auditBatchId = await admin.mutation(api.auditLog.beginOperation, { batches: 2 });
  const args = { auditBatchId, discountCodeIds: [discountCodeId] };

  await admin.mutation(api.discountCodes.setActiveMany, { ...args, active: true });
  await expect(
    admin.mutation(api.discountCodes.setActiveMany, { ...args, active: false }),
  ).rejects.toThrow("Audit operation does not match this action");

  const discount = await app.run(async (ctx) => await ctx.db.get("discountCodes", discountCodeId));

  expect(discount?.active).toBe(true);
});

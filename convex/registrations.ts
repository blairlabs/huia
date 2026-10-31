import { v, ConvexError } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { z } from "zod";
import { internal } from "./_generated/api";
import { action, internalQuery, mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { listActiveParticipantFields, listParticipantFields } from "./lib/participantFields";
import {
  eventCountsAfterDeletes,
  getEventWithMembership,
  requireEventWithMembership,
  requirePublicEventBySlug,
} from "@/convex/lib/events";
import { isAcceptingRegistrations } from "@/shared/event-status";
import { setTicketCheckedIn } from "./lib/checkIn";
import { sendConfirmationResend, type ConfirmationResendTarget } from "./lib/confirmationResends";
import type { ConfirmationSendResult } from "@/shared/confirmation-email";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "@/shared/capped-list";
import { FIELD_VALUES_IMPORT_LIMIT } from "@/shared/limits";
import {
  answerHasValue,
  isAnswerEmpty,
  isTextAnswer,
  isValidChoiceAnswer,
} from "@/shared/participant-answers";
import {
  assertSeatsAvailable,
  isEventFull,
  reclaimLapsedHolds,
  spotsRemaining,
} from "./lib/capacity";
import { eventDashboardUrl, scheduleEventNotification } from "./notifications/notificationTriggers";
import {
  assertEmailAvailableForEvent,
  buildFieldValuesFromFields,
  confirmRegistration,
  insertRegistrationWithTicket,
  joinTicketsForRegistrationPage,
  ticketForRegistration,
  validateAndBuildFieldValues,
  validateAttendee,
  type FieldValues,
} from "@/convex/lib/registrations";
import {
  answerCountDeltasFromValues,
  answerCountDeltasOnUpdate,
  applyFieldAnswerCountDeltas,
  decrementFieldAnswerCountsFromValues,
  syncFieldAnswerCountsOnUpdate,
} from "@/convex/lib/participantFieldAnswerCounts";

const answerValue = v.union(v.string(), v.boolean(), v.null());

type AnswerValue = string | boolean | null;

const IMPORT_BATCH_LIMIT = 50;
const EXPORT_SELECTED_LIMIT = 500;
const EXPORT_PAGE_LIMIT = 500;
const CHECK_IN_SEARCH_LIMIT = 20;

const SEARCHABLE_TERM = /[\p{L}\p{N}]/u;

export const register = mutation({
  args: {
    eventSlug: v.string(),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    answers: v.record(v.string(), answerValue),
  },
  handler: async (ctx, args) => {
    const { event } = await requirePublicEventBySlug(ctx, args.eventSlug);

    if (!isAcceptingRegistrations(event.status)) {
      throw new ConvexError("Registration is closed for this event");
    }

    if (event.ticketPriceCents > 0) {
      throw new ConvexError("This event requires payment; use checkout");
    }

    const { name, email } = validateAttendee(args.attendeeName, args.attendeeEmail);
    await assertEmailAvailableForEvent(ctx, event, email);
    const fieldValues = await validateAndBuildFieldValues(ctx, event, args.answers);

    await assertSeatsAvailable(ctx, event);

    return confirmRegistration(ctx, { event, name, email, fieldValues });
  },
});

export const listForEvent = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return toCappedList([]);

    const overRead = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .order("desc")
      .take(CAPPED_LIST_READ_LIMIT);

    const list = toCappedList(overRead, event.registeredCount);

    return { ...list, rows: await joinTicketsForRegistrationPage(ctx, eventId, list.rows) };
  },
});

export const searchForEvent = query({
  args: { eventId: v.id("events"), term: v.string() },
  handler: async (ctx, { eventId, term }) => {
    await requireEventWithMembership(ctx, eventId);
    const search = term.trim();

    if (!SEARCHABLE_TERM.test(search)) return [];

    const [byName, byEmail] = await Promise.all([
      ctx.db
        .query("registrations")
        .withSearchIndex("search_attendee_name", (q) =>
          q.search("attendeeName", search).eq("eventId", eventId),
        )
        .take(CHECK_IN_SEARCH_LIMIT),
      ctx.db
        .query("registrations")
        .withSearchIndex("search_attendee_email", (q) =>
          q.search("attendeeEmail", search).eq("eventId", eventId),
        )
        .take(CHECK_IN_SEARCH_LIMIT),
    ]);

    const seen = new Set<Id<"registrations">>();
    const matches: Doc<"registrations">[] = [];

    for (const registration of [...byName, ...byEmail]) {
      if (seen.has(registration._id)) continue;
      seen.add(registration._id);
      matches.push(registration);
    }

    return await Promise.all(
      matches.map(async (registration) =>
        Object.assign(registration, {
          ticket: await ticketForRegistration(ctx, registration._id),
        }),
      ),
    );
  },
});

export const exportPage = query({
  args: {
    eventId: v.id("events"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { eventId, paginationOpts }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) {
      return {
        page: [],
        isDone: true,
        continueCursor: "",
      };
    }

    if (paginationOpts.numItems > EXPORT_PAGE_LIMIT) {
      throw new ConvexError(`Cannot export more than ${EXPORT_PAGE_LIMIT} registrations at once`);
    }

    const page = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .order("asc")
      .paginate(paginationOpts);

    return {
      ...page,
      page: await Promise.all(page.page.map((reg) => registrationExportRow(ctx, reg))),
    };
  },
});

export const exportByIds = query({
  args: {
    eventId: v.id("events"),
    registrationIds: v.array(v.id("registrations")),
  },
  handler: async (ctx, { eventId, registrationIds }) => {
    await requireEventWithMembership(ctx, eventId);

    if (registrationIds.length > EXPORT_SELECTED_LIMIT) {
      throw new ConvexError(
        `Cannot export more than ${EXPORT_SELECTED_LIMIT} selected registrations at once`,
      );
    }

    const rows = [];

    for (const registrationId of registrationIds) {
      const reg = await ctx.db.get("registrations", registrationId);

      if (!reg) continue;

      if (reg.eventId !== eventId) {
        throw new ConvexError("Registrations must belong to the same event");
      }

      rows.push(await registrationExportRow(ctx, reg));
    }

    return rows;
  },
});

export const importBatch = mutation({
  args: {
    eventId: v.id("events"),
    rows: v.array(
      v.object({
        rowNumber: v.number(),
        attendeeName: v.string(),
        attendeeEmail: v.string(),
        answers: v.record(v.string(), answerValue),
      }),
    ),
    sendConfirmationEmails: v.boolean(),
  },
  handler: async (ctx, { eventId, rows, sendConfirmationEmails }) => {
    if (rows.length > IMPORT_BATCH_LIMIT) {
      throw new ConvexError(`Cannot import more than ${IMPORT_BATCH_LIMIT} registrations at once`);
    }

    const event = await requireEventWithMembership(ctx, eventId);
    const fields = await listActiveParticipantFields(ctx, eventId);
    const enforceUniqueEmails = !event.allowMultipleRegistrationsPerEmail;
    const importedEmails = new Set<string>();
    const failed: { rowNumber: number; email: string; reason: string }[] = [];
    const fieldDeltas = new Map<Id<"participantFields">, number>();
    const successfulCandidates: { name: string; email: string; fieldValues: FieldValues }[] = [];

    const countedEvent = event.capacity > 0 ? await reclaimLapsedHolds(ctx, event._id) : event;

    let seatsLeft = countedEvent ? (spotsRemaining(countedEvent) ?? Number.POSITIVE_INFINITY) : 0;

    for (const row of rows) {
      try {
        const attendee = validateAttendee(row.attendeeName, row.attendeeEmail);

        if (enforceUniqueEmails) {
          if (importedEmails.has(attendee.email)) {
            throw new ConvexError("Duplicate email in CSV");
          }

          await assertEmailAvailableForEvent(ctx, event, attendee.email);
        }

        const fieldValues = buildFieldValuesFromFields(fields, row.answers);

        if (seatsLeft <= 0) throw new ConvexError("Event is full");
        successfulCandidates.push({ name: attendee.name, email: attendee.email, fieldValues });
        seatsLeft -= 1;

        if (enforceUniqueEmails) importedEmails.add(attendee.email);
      } catch (err) {
        failed.push({
          rowNumber: row.rowNumber,
          email: row.attendeeEmail.trim().toLowerCase(),
          reason: importFailureReason(err),
        });
      }
    }

    await Promise.all(
      successfulCandidates.map(async (candidate) => {
        await insertRegistrationWithTicket(ctx, {
          event,
          name: candidate.name,
          email: candidate.email,
          fieldValues: candidate.fieldValues,
          sendConfirmationEmail: sendConfirmationEmails,
        });
      }),
    );

    for (const candidate of successfulCandidates) {
      mergeFieldDeltas(fieldDeltas, answerCountDeltasFromValues(ctx, candidate.fieldValues, 1));
    }

    const imported = successfulCandidates.length;

    if (imported > 0) {
      const wasFull = isEventFull(countedEvent ?? event);

      await ctx.db.patch("events", event._id, {
        registeredCount: event.registeredCount + imported,
        updatedAt: Date.now(),
      });
      await applyFieldAnswerCountDeltas(ctx, fieldDeltas);

      const updated = await ctx.db.get("events", event._id);

      if (updated) {
        await scheduleEventNotification(ctx, {
          orgId: event.orgId,
          kind: "registration.imported",
          event: updated,
          count: imported,
          url: eventDashboardUrl(event._id, "participants"),
        });

        if (wasFull !== isEventFull(updated)) {
          await scheduleEventNotification(ctx, {
            orgId: event.orgId,
            kind: isEventFull(updated) ? "event.full" : "event.space_available",
            event: updated,
            url: eventDashboardUrl(event._id, "participants"),
          });
        }
      }
    }

    return { imported, failed };
  },
});

export const remove = mutation({
  args: { registrationId: v.id("registrations") },
  handler: async (ctx, { registrationId }) => {
    const { reg, event } = await requireOrganiserForRegistration(ctx, registrationId);
    const wasFull = isEventFull(event);
    const wasCheckedIn = await deleteRegistration(ctx, reg);
    await ctx.db.patch(
      "events",
      event._id,
      eventCountsAfterDeletes(event, { registrations: 1, checkedIn: wasCheckedIn ? 1 : 0 }),
    );

    const updated = await ctx.db.get("events", event._id);

    if (updated) {
      await scheduleEventNotification(ctx, {
        orgId: event.orgId,
        kind: "registration.deleted",
        event: updated,
        person: reg.attendeeName,
        url: eventDashboardUrl(event._id, "participants"),
      });

      if (wasFull !== isEventFull(updated)) {
        await scheduleEventNotification(ctx, {
          orgId: event.orgId,
          kind: isEventFull(updated) ? "event.full" : "event.space_available",
          event: updated,
          url: eventDashboardUrl(event._id, "participants"),
        });
      }
    }
  },
});

const BULK_MUTATION_LIMIT = 100;

export const removeMany = mutation({
  args: { registrationIds: v.array(v.id("registrations")) },
  handler: async (ctx, { registrationIds }) => {
    if (registrationIds.length === 0) return;

    if (registrationIds.length > BULK_MUTATION_LIMIT) {
      throw new ConvexError(`Cannot delete more than ${BULK_MUTATION_LIMIT} registrations at once`);
    }

    const registrations = (
      await Promise.all(
        [...new Set(registrationIds)].map((registrationId) =>
          ctx.db.get("registrations", registrationId),
        ),
      )
    ).filter((reg) => reg !== null);

    if (registrations.length === 0) return;

    const event = await requireEventWithMembership(ctx, registrations[0].eventId);
    const wasFull = isEventFull(event);
    let checkedInDeleted = 0;

    for (const reg of registrations) {
      if (reg.eventId !== event._id) {
        throw new ConvexError("Registrations must belong to the same event");
      }

      if (await deleteRegistration(ctx, reg)) checkedInDeleted += 1;
    }

    await ctx.db.patch(
      "events",
      event._id,
      eventCountsAfterDeletes(event, {
        registrations: registrations.length,
        checkedIn: checkedInDeleted,
      }),
    );

    const updated = await ctx.db.get("events", event._id);

    if (updated) {
      await scheduleEventNotification(ctx, {
        orgId: event.orgId,
        kind: "registration.deleted",
        event: updated,
        person: registrations.length === 1 ? registrations[0].attendeeName : undefined,
        count: registrations.length,
        url: eventDashboardUrl(event._id, "participants"),
      });

      if (wasFull !== isEventFull(updated)) {
        await scheduleEventNotification(ctx, {
          orgId: event.orgId,
          kind: isEventFull(updated) ? "event.full" : "event.space_available",
          event: updated,
          url: eventDashboardUrl(event._id, "participants"),
        });
      }
    }
  },
});

type FieldValuesImportRow = {
  rowNumber: number;
  registrationId: string;
  answers: Record<string, AnswerValue>;
};

async function resolveFieldValuesImportRow(
  ctx: MutationCtx,
  eventId: Id<"events">,
  fields: Doc<"participantFields">[],
  row: FieldValuesImportRow,
) {
  const registrationId = ctx.db.normalizeId("registrations", row.registrationId.trim());
  const reg = registrationId ? await ctx.db.get("registrations", registrationId) : null;

  if (!reg || reg.eventId !== eventId) throw new ConvexError("Registration not found");

  const answeredFields = fields.filter((field) => row.answers[field._id] !== undefined);

  return {
    reg,
    fieldValues: { ...reg.fieldValues, ...buildFieldValuesFromFields(answeredFields, row.answers) },
  };
}

export const importFieldValues = mutation({
  args: {
    eventId: v.id("events"),
    rows: v.array(
      v.object({
        rowNumber: v.number(),
        registrationId: v.string(),
        answers: v.record(v.string(), answerValue),
      }),
    ),
  },
  handler: async (ctx, { eventId, rows }) => {
    if (rows.length > FIELD_VALUES_IMPORT_LIMIT) {
      throw new ConvexError(
        `Cannot update more than ${FIELD_VALUES_IMPORT_LIMIT} registrations at once`,
      );
    }

    await requireEventWithMembership(ctx, eventId);
    const fields = await listActiveParticipantFields(ctx, eventId);
    const seen = new Set<string>();
    const updates: Awaited<ReturnType<typeof resolveFieldValuesImportRow>>[] = [];
    const failed: { rowNumber: number; email: string; reason: string }[] = [];

    for (const row of rows) {
      try {
        if (seen.has(row.registrationId.trim())) {
          throw new ConvexError("Duplicate Registration ID in CSV");
        }

        seen.add(row.registrationId.trim());
        updates.push(await resolveFieldValuesImportRow(ctx, eventId, fields, row));
      } catch (err) {
        failed.push({
          rowNumber: row.rowNumber,
          email: row.registrationId.trim(),
          reason: importFailureReason(err),
        });
      }
    }

    if (failed.length > 0) return { imported: 0, failed };

    const now = Date.now();
    const fieldDeltas = new Map<Id<"participantFields">, number>();

    for (const { reg, fieldValues } of updates) {
      await ctx.db.patch("registrations", reg._id, { fieldValues, updatedAt: now });
      mergeFieldDeltas(fieldDeltas, answerCountDeltasOnUpdate(ctx, reg.fieldValues, fieldValues));
    }

    await applyFieldAnswerCountDeltas(ctx, fieldDeltas);

    return { imported: updates.length, failed };
  },
});

export const update = mutation({
  args: {
    registrationId: v.id("registrations"),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    answers: v.record(v.string(), answerValue),
    checkedIn: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { reg, event, membership } = await requireOrganiserForRegistration(
      ctx,
      args.registrationId,
    );

    const { name, email } = validateAttendee(args.attendeeName, args.attendeeEmail);

    if (email !== reg.attendeeEmail) {
      await assertEmailAvailableForEvent(ctx, event, email, reg._id);
    }

    const fields = await listParticipantFields(ctx, event._id);
    const fieldValues = { ...reg.fieldValues };

    for (const field of fields) {
      const isArchived = field.archivedAt !== undefined;

      if (isArchived && !answerHasValue(reg.fieldValues[field._id]?.value)) continue;

      const raw = args.answers[field._id];

      if (!isArchived && field.required && isAnswerEmpty(raw, field.type)) {
        throw new ConvexError(`${field.label} is required`);
      }

      if (!isArchived && isTextAnswer(raw) && !isValidChoiceAnswer(field, raw)) {
        throw new ConvexError(`Select a valid ${field.label}`);
      }

      fieldValues[field._id] = {
        labelSnapshot: field.label,
        typeSnapshot: field.type,
        value: raw === undefined ? null : raw,
      };
    }

    const ticket = await ticketForRegistration(ctx, reg._id);

    if (!ticket) throw new ConvexError("Ticket not found");

    const now = Date.now();
    await ctx.db.patch("registrations", reg._id, {
      attendeeName: name,
      attendeeEmail: email,
      fieldValues,
      updatedAt: now,
    });

    await syncFieldAnswerCountsOnUpdate(ctx, reg.fieldValues, fieldValues);

    await setTicketCheckedIn(ctx, ticket, event, args.checkedIn, membership._id);

    const updated = await ctx.db.get("events", event._id);

    if (updated) {
      await scheduleEventNotification(ctx, {
        orgId: event.orgId,
        kind: "registration.updated",
        event: updated,
        person: name,
        url: eventDashboardUrl(event._id, "participants"),
      });
    }
  },
});

export const resendTarget = internalQuery({
  args: { registrationId: v.id("registrations") },
  handler: async (ctx, { registrationId }) => {
    const { reg } = await requireOrganiserForRegistration(ctx, registrationId);
    const ticket = await ticketForRegistration(ctx, reg._id);

    if (!ticket) throw new ConvexError("Ticket not found");

    return {
      eventId: reg.eventId,
      email: reg.attendeeEmail,
      accessToken: ticket.accessToken,
    };
  },
});

// eslint-disable-next-line @convex-dev/require-access-control -- resendTarget runs requireAdmin before this action sends anything.
export const resendConfirmation = action({
  args: { registrationId: v.id("registrations") },
  handler: async (ctx, { registrationId }): Promise<ConfirmationSendResult> => {
    const target: ConfirmationResendTarget = await ctx.runQuery(
      internal.registrations.resendTarget,
      { registrationId },
    );

    return await sendConfirmationResend(ctx, target);
  },
});

async function requireOrganiserForRegistration(
  ctx: QueryCtx | MutationCtx,
  registrationId: Id<"registrations">,
) {
  const reg = await ctx.db.get("registrations", registrationId);

  if (!reg) throw new ConvexError("Registration not found");
  const event = await ctx.db.get("events", reg.eventId);

  if (!event) throw new ConvexError("Event not found");
  const membership = await requireAdmin(ctx, event.orgId);

  return { reg, event, membership };
}

async function registrationExportRow(ctx: QueryCtx, reg: Doc<"registrations">) {
  const ticket = await ticketForRegistration(ctx, reg._id);

  return {
    _id: reg._id,
    attendeeName: reg.attendeeName,
    attendeeEmail: reg.attendeeEmail,
    fieldValues: reg.fieldValues,
    checkedIn: Boolean(ticket?.checkedInAt),
  };
}

function mergeFieldDeltas(
  target: Map<Id<"participantFields">, number>,
  source: Map<Id<"participantFields">, number>,
) {
  for (const [fieldId, delta] of source) {
    target.set(fieldId, (target.get(fieldId) ?? 0) + delta);
  }
}

function importFailureReason(cause: unknown): string {
  const data = cause instanceof ConvexError ? z.string().safeParse(cause.data) : null;

  return data?.success && data.data.trim() ? data.data : "Could not import participant";
}

async function deleteRegistration(
  ctx: MutationCtx,
  reg: { _id: Id<"registrations">; fieldValues: FieldValues },
): Promise<boolean> {
  const ticket = await ticketForRegistration(ctx, reg._id);
  await decrementFieldAnswerCountsFromValues(ctx, reg.fieldValues);

  if (ticket) await ctx.db.delete("tickets", ticket._id);
  await ctx.db.delete("registrations", reg._id);

  return Boolean(ticket?.checkedInAt);
}

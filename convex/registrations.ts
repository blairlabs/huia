import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireMembership } from "./lib/auth";
import {
  getEventWithMembership,
  isAcceptingRegistrations,
  requireEventWithMembership,
} from "@/convex/lib/events";
import { setTicketCheckedIn } from "./lib/checkIn";
import { LIST_LIMIT } from "./lib/limits";
import { answerHasValue, isAnswerEmpty } from "./lib/participantAnswers";
import {
  buildFieldValuesFromFields,
  confirmRegistration,
  insertRegistrationWithTicket,
  validateAndBuildFieldValues,
  validateAttendee,
  type FieldValues,
} from "@/convex/lib/registrations";
import {
  answerCountDeltasFromValues,
  applyFieldAnswerCountDeltas,
  decrementFieldAnswerCountsFromValues,
  syncFieldAnswerCountsOnUpdate,
} from "@/convex/lib/participantFieldAnswerCounts";

const answerValue = v.union(v.string(), v.boolean(), v.null());
const IMPORT_BATCH_LIMIT = 50;
const EXPORT_SELECTED_LIMIT = 500;
const EXPORT_PAGE_LIMIT = 500;

export const register = mutation({
  args: {
    orgSlug: v.string(),
    eventSlug: v.string(),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    answers: v.record(v.string(), answerValue),
  },
  handler: async (ctx, args) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", args.orgSlug))
      .unique();
    if (!org) throw new ConvexError("Event not found");
    const event = await ctx.db
      .query("events")
      .withIndex("by_org_and_slug", (q) => q.eq("orgId", org._id).eq("slug", args.eventSlug))
      .unique();
    if (!event) throw new ConvexError("Event not found");
    if (!isAcceptingRegistrations(event.status)) {
      throw new ConvexError("Registration is closed for this event");
    }
    if (event.ticketPriceCents > 0) {
      throw new ConvexError("This event requires payment; use checkout");
    }

    const { name, email } = validateAttendee(args.attendeeName, args.attendeeEmail);
    const fieldValues = await validateAndBuildFieldValues(ctx, event, args.answers);
    return confirmRegistration(ctx, { event, name, email, fieldValues });
  },
});

export const listForEvent = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);
    if (!event) return [];
    const registrations = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .order("desc")
      .take(LIST_LIMIT);
    return Promise.all(
      registrations.map(async (reg) => {
        const ticket = await ctx.db
          .query("tickets")
          .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
          .unique();
        return { ...reg, ticket };
      }),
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
      const reg = await ctx.db.get(registrationId);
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
    const fields = (
      await ctx.db
        .query("participantFields")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .collect()
    ).filter((field) => field.archivedAt === undefined);
    const importedEmails = new Set<string>();
    const failed: { rowNumber: number; email: string; reason: string }[] = [];
    const fieldDeltas = new Map<Id<"participantFields">, number>();
    const candidates: {
      rowNumber: number;
      name: string;
      email: string;
      fieldValues: FieldValues;
    }[] = [];

    for (const row of rows) {
      try {
        const attendee = validateAttendee(row.attendeeName, row.attendeeEmail);
        if (importedEmails.has(attendee.email)) {
          throw new ConvexError("Duplicate email in CSV");
        }
        const fieldValues = buildFieldValuesFromFields(fields, row.answers);
        candidates.push({
          rowNumber: row.rowNumber,
          name: attendee.name,
          email: attendee.email,
          fieldValues,
        });
        importedEmails.add(attendee.email);
      } catch (err) {
        failed.push({
          rowNumber: row.rowNumber,
          email: row.attendeeEmail.trim().toLowerCase(),
          reason: importFailureReason(err),
        });
      }
    }

    const checked = await Promise.all(
      candidates.map(async (candidate) => {
        const existing = await ctx.db
          .query("registrations")
          .withIndex("by_event_and_email", (q) =>
            q.eq("eventId", eventId).eq("attendeeEmail", candidate.email),
          )
          .first();
        if (existing) {
          return {
            kind: "failed" as const,
            failure: {
              rowNumber: candidate.rowNumber,
              email: candidate.email,
              reason: "A registration with this email already exists",
            },
          };
        }
        return { kind: "success" as const, candidate };
      }),
    );
    const successfulCandidates = [];
    for (const result of checked) {
      if (result.kind === "failed") {
        failed.push(result.failure);
      } else {
        successfulCandidates.push(result.candidate);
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
      mergeFieldDeltas(fieldDeltas, answerCountDeltasFromValues(candidate.fieldValues, 1));
    }
    const imported = successfulCandidates.length;

    if (imported > 0) {
      await ctx.db.patch(event._id, {
        registeredCount: event.registeredCount + imported,
        updatedAt: Date.now(),
      });
      await applyFieldAnswerCountDeltas(ctx, fieldDeltas);
    }

    return { imported, failed };
  },
});

export const remove = mutation({
  args: { registrationId: v.id("registrations") },
  handler: async (ctx, { registrationId }) => {
    const { reg, event } = await requireOrganiserForRegistration(ctx, registrationId);
    const wasCheckedIn = await deleteRegistration(ctx, reg);
    await ctx.db.patch(event._id, {
      registeredCount: Math.max(0, event.registeredCount - 1),
      checkedInCount: wasCheckedIn ? Math.max(0, event.checkedInCount - 1) : event.checkedInCount,
      updatedAt: Date.now(),
    });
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

    let event: Doc<"events"> | null = null;
    let deletedCount = 0;
    let checkedInDeleted = 0;

    for (const registrationId of registrationIds) {
      const reg = await ctx.db.get(registrationId);
      if (!reg) continue;

      if (!event) {
        const regEvent = await ctx.db.get(reg.eventId);
        if (!regEvent) continue;
        event = regEvent;
        await requireMembership(ctx, event.orgId);
      } else if (reg.eventId !== event._id) {
        throw new ConvexError("Registrations must belong to the same event");
      }

      const wasCheckedIn = await deleteRegistration(ctx, reg);
      deletedCount += 1;
      if (wasCheckedIn) checkedInDeleted += 1;
    }

    if (event && deletedCount > 0) {
      await ctx.db.patch(event._id, {
        registeredCount: Math.max(0, event.registeredCount - deletedCount),
        checkedInCount: Math.max(0, event.checkedInCount - checkedInDeleted),
        updatedAt: Date.now(),
      });
    }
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

    const fields = await ctx.db
      .query("participantFields")
      .withIndex("by_event", (q) => q.eq("eventId", event._id))
      .collect();
    const fieldValues = { ...reg.fieldValues };
    for (const field of fields) {
      const isArchived = field.archivedAt !== undefined;
      if (isArchived && !answerHasValue(reg.fieldValues[field._id]?.value)) continue;

      const raw = args.answers[field._id];
      if (!isArchived && field.required && isAnswerEmpty(raw, field.type)) {
        throw new ConvexError(`${field.label} is required`);
      }
      if (
        !isArchived &&
        field.type === "select" &&
        typeof raw === "string" &&
        raw.trim() !== "" &&
        !(field.options ?? []).includes(raw)
      ) {
        throw new ConvexError(`Select a valid ${field.label}`);
      }
      fieldValues[field._id] = {
        labelSnapshot: field.label,
        typeSnapshot: field.type,
        value: raw === undefined ? null : raw,
      };
    }

    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
      .unique();
    if (!ticket) throw new ConvexError("Ticket not found");

    const now = Date.now();
    await ctx.db.patch(reg._id, {
      attendeeName: name,
      attendeeEmail: email,
      fieldValues,
      updatedAt: now,
    });

    await syncFieldAnswerCountsOnUpdate(ctx, reg.fieldValues, fieldValues);

    await setTicketCheckedIn(ctx, ticket, event, args.checkedIn, membership._id);
  },
});

async function requireOrganiserForRegistration(
  ctx: MutationCtx,
  registrationId: Id<"registrations">,
) {
  const reg = await ctx.db.get(registrationId);
  if (!reg) throw new ConvexError("Registration not found");
  const event = await ctx.db.get(reg.eventId);
  if (!event) throw new ConvexError("Event not found");
  const membership = await requireMembership(ctx, event.orgId);
  return { reg, event, membership };
}

async function registrationExportRow(ctx: QueryCtx, reg: Doc<"registrations">) {
  const ticket = await ctx.db
    .query("tickets")
    .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
    .unique();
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

function importFailureReason(err: unknown): string {
  if (err instanceof ConvexError && typeof err.data === "string") {
    return err.data;
  }
  return "Could not import participant";
}

async function deleteRegistration(
  ctx: MutationCtx,
  reg: { _id: Id<"registrations">; fieldValues: FieldValues },
): Promise<boolean> {
  const ticket = await ctx.db
    .query("tickets")
    .withIndex("by_registration", (q) => q.eq("registrationId", reg._id))
    .unique();
  await decrementFieldAnswerCountsFromValues(ctx, reg.fieldValues);
  if (ticket) await ctx.db.delete(ticket._id);
  await ctx.db.delete(reg._id);
  return Boolean(ticket?.checkedInAt);
}

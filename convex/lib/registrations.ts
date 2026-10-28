import { listActiveParticipantFields } from "./participantFields";
import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { isValidEmail } from "./email";
import { isAnswerEmpty } from "./participantAnswers";
import { incrementFieldAnswerCountsFromValues } from "@/convex/lib/participantFieldAnswerCounts";
import { randomToken } from "./tokens";
import { scheduleDiscordWebhookEvent } from "./discordWebhookDelivery";

type AnswerValue = string | boolean | null;

export type FieldValues = Record<
  string,
  {
    labelSnapshot: string;
    typeSnapshot: Doc<"participantFields">["type"];
    value: AnswerValue;
  }
>;

function validateCheckboxAnswer(field: Doc<"participantFields">, raw: AnswerValue): void {
  if (raw !== true && raw !== false) {
    throw new ConvexError(`${field.label} must be a yes/no value`);
  }
}

function validateTextAnswer(
  field: Doc<"participantFields">,
  raw: AnswerValue,
): asserts raw is string {
  if (raw === true || raw === false || raw === null) {
    throw new ConvexError(`${field.label} must be text`);
  }
}

// fallow-ignore-next-line complexity
function validateSelectAnswer(field: Doc<"participantFields">, raw: AnswerValue): void {
  validateTextAnswer(field, raw);

  if (raw.trim() !== "" && !(field.options ?? []).includes(raw)) {
    throw new ConvexError(`Select a valid ${field.label}`);
  }
}

// fallow-ignore-next-line complexity
function validateAnswerType(field: Doc<"participantFields">, raw: AnswerValue): void {
  switch (field.type) {
    case "checkbox":
      validateCheckboxAnswer(field, raw);

      return;
    case "text":
    case "textarea":
      validateTextAnswer(field, raw);

      return;
    case "select":
      validateSelectAnswer(field, raw);

      return;
  }
}

export async function validateAndBuildFieldValues(
  ctx: MutationCtx,
  event: Doc<"events">,
  answers: Record<string, AnswerValue>,
): Promise<FieldValues> {
  const fields = await listActiveParticipantFields(ctx, event._id);

  return buildFieldValuesFromFields(fields, answers);
}

export function buildFieldValuesFromFields(
  fields: Doc<"participantFields">[],
  answers: Record<string, AnswerValue>,
) {
  const fieldValues: FieldValues = {};

  for (const field of fields) {
    const raw = answers[field._id];

    if (field.required && isAnswerEmpty(raw, field.type)) {
      throw new ConvexError(`${field.label} is required`);
    }

    // Only persist a value whose runtime type matches the field definition, so
    // a malformed client payload can't slip an invalid type into the snapshot.
    if (raw !== undefined && raw !== null) {
      validateAnswerType(field, raw);
    }

    fieldValues[field._id] = {
      labelSnapshot: field.label,
      typeSnapshot: field.type,
      value: raw === undefined ? null : raw,
    };
  }

  return fieldValues;
}

export function validateAttendee(name: string, email: string) {
  const trimmedName = name.trim();
  const trimmedEmail = email.trim().toLowerCase();

  if (!trimmedName) throw new ConvexError("Name is required");

  if (!isValidEmail(trimmedEmail)) throw new ConvexError("A valid email is required");

  return { name: trimmedName, email: trimmedEmail };
}

/**
 * Enforces the Event's one-registration-per-email setting. Callers that create
 * a Registration pass the attendee email through here first. Paid checkout
 * completion deliberately skips this: a payment that already went through must
 * register even if another Registration appeared in the meantime.
 */
export async function assertEmailAvailableForEvent(
  ctx: MutationCtx,
  event: Doc<"events">,
  email: string,
  excludeRegistrationId?: Id<"registrations">,
): Promise<void> {
  if (event.allowMultipleRegistrationsPerEmail) return;

  let query = ctx.db
    .query("registrations")
    .withIndex("by_event_and_email", (q) => q.eq("eventId", event._id).eq("attendeeEmail", email));

  // Filter out the registration being edited before taking the first match.
  // Turning the setting off can leave several Registrations on one email, and
  // an unfiltered first() could return the registration being edited while
  // another duplicate exists.
  if (excludeRegistrationId) {
    query = query.filter((q) => q.neq(q.field("_id"), excludeRegistrationId));
  }

  const existing = await query.first();

  if (existing) {
    throw new ConvexError("This email is already registered for this event");
  }
}

/**
 * The one Ticket a Registration owns, or null. Every Registration gets its
 * Ticket in the same mutation, so a missing Ticket means the data is broken.
 */
export async function ticketForRegistration(
  ctx: QueryCtx,
  registrationId: Id<"registrations">,
): Promise<Doc<"tickets"> | null> {
  return await ctx.db
    .query("tickets")
    .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
    .unique();
}

/**
 * Joins Tickets onto a newest-first page of Registrations with one indexed
 * read instead of one query per row. Tickets are inserted with their
 * Registration and deleted with it, so the newest page of Tickets belongs to
 * the newest page of Registrations.
 */
export async function joinTicketsForRegistrationPage<T extends Doc<"registrations">>(
  ctx: QueryCtx,
  eventId: Id<"events">,
  registrations: T[],
): Promise<(T & { ticket: Doc<"tickets"> | null })[]> {
  if (registrations.length === 0) return [];

  const tickets = await ctx.db
    .query("tickets")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .order("desc")
    .take(registrations.length);

  const ticketByRegistration = new Map(tickets.map((ticket) => [ticket.registrationId, ticket]));

  return registrations.map((registration) => ({
    ...registration,
    ticket: ticketByRegistration.get(registration._id) ?? null,
  }));
}

export async function confirmRegistration(
  ctx: MutationCtx,
  args: {
    event: Doc<"events">;
    name: string;
    email: string;
    fieldValues: FieldValues;
    /** The checkout held the seat; converting it frees one held seat. */
    fromHold?: boolean;
  },
): Promise<{ accessToken: string; registrationId: Id<"registrations"> }> {
  // Counters come from a fresh read: capacity checks in the same mutation may
  // have released holds, so the caller's event doc can be stale.
  const event = await ctx.db.get("events", args.event._id);

  if (!event) throw new ConvexError("Event not found");

  const result = await insertRegistrationWithTicket(ctx, {
    event,
    name: args.name,
    email: args.email,
    fieldValues: args.fieldValues,
    sendConfirmationEmail: true,
    notifyWebhook: true,
  });

  const heldCount = args.fromHold ? Math.max(0, event.heldCount - 1) : event.heldCount;

  await ctx.db.patch("events", event._id, {
    registeredCount: event.registeredCount + 1,
    heldCount,
    updatedAt: Date.now(),
  });

  await incrementFieldAnswerCountsFromValues(ctx, args.fieldValues);

  return result;
}

export async function insertRegistrationWithTicket(
  ctx: MutationCtx,
  args: {
    event: Doc<"events">;
    name: string;
    email: string;
    fieldValues: FieldValues;
    sendConfirmationEmail: boolean;
    /** Opt-in: imports, seeds and edits must stay silent. */
    notifyWebhook?: boolean;
  },
): Promise<{ accessToken: string; registrationId: Id<"registrations"> }> {
  const now = Date.now();

  const registrationId = await ctx.db.insert("registrations", {
    eventId: args.event._id,
    attendeeName: args.name,
    attendeeEmail: args.email,
    fieldValues: args.fieldValues,
    updatedAt: now,
  });

  const accessToken = randomToken();
  await ctx.db.insert("tickets", {
    registrationId,
    eventId: args.event._id,
    accessToken,
    totpSecret: randomToken(),
    updatedAt: now,
  });

  if (args.sendConfirmationEmail) {
    await ctx.scheduler.runAfter(0, internal.emails.sendConfirmation, {
      accessToken,
    });
  }

  if (args.notifyWebhook) {
    await scheduleDiscordWebhookEvent(ctx, {
      orgId: args.event.orgId,
      eventId: args.event._id,
      kind: "registration.created",
      participantName: args.name,
    });
  }

  return { accessToken, registrationId };
}

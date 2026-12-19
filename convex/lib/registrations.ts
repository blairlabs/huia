import { listActiveParticipantFields, listParticipantFields } from "@/convex/lib/participantFields";
import { ConvexError } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import {
  answersExceedTotal,
  isSelectAnswer,
  isSelectLabelInput,
  keptSelectAnswer,
  PARTICIPANT_ANSWERS_TOTAL_MESSAGE,
  type AnyParticipantAnswer,
  type ParticipantAnswerInput,
  type ParticipantAnswerValue,
  participantAnswerError,
  resolveAnswerString,
  type SelectAnswer,
  type SelectLabelInput,
  storedAnswerValue,
} from "@/shared/participant-answers";
import { isActiveParticipantField } from "@/shared/participant-field-state";
import { optionLabelKey } from "@/shared/participant-fields";
import { validationError } from "@/convex/lib/zodMutations";
import { incrementFieldAnswerCountsFromValues } from "@/convex/lib/participantFieldAnswerCounts";
import { randomToken } from "@/shared/random-token";
import { isEventFull } from "@/shared/seats";
import { countRegistrationDays, registrationDayAt } from "@/convex/lib/registrationDays";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import { notifyCapacityChange } from "@/convex/lib/capacityChange";
import { personIndexFields } from "@/convex/lib/tablePages";
import { isPhoneAnswer, phoneAnswerSearchText } from "@/shared/phone";

/** Stored map of Participant Field IDs to snapshot answers on a Registration. */
export type FieldValues = Doc<"registrations">["fieldValues"];

/** Build searchable plain text from phone and select answers in `fieldValues`. */
export function fieldValuesSearchText(fieldValues: FieldValues): string {
  return Object.values(fieldValues)
    .flatMap((answer) => {
      if (answer.typeSnapshot === "phone" && isPhoneAnswer(answer.value))
        return [phoneAnswerSearchText(answer.value)];

      return isSelectAnswer(answer.value) ? [answer.value.label] : [];
    })
    .join(" ");
}

/** Validate visitor-submitted answers against active non-admin Participant Fields for `event` and build a `FieldValues` map within the total character limit. */
export async function validateAndBuildFieldValues(
  ctx: MutationCtx,
  event: Doc<"events">,
  answers: Record<string, ParticipantAnswerInput>,
  country: string,
  keptValues: FieldValues = {},
): Promise<FieldValues> {
  const fields = await listActiveParticipantFields(ctx, event._id);

  for (const field of fields) {
    if (field.filledBy === "admin" && Object.hasOwn(answers, field._id)) {
      throw validationError(["answers", field._id], "Only an admin can fill this field");
    }
  }

  return buildFieldValuesFromFields(
    fields.filter((field) => field.filledBy !== "admin"),
    answers,
    keptValues,
    country,
  );
}

function assertParticipantAnswer(
  field: Doc<"participantFields">,
  raw: AnyParticipantAnswer,
  options?: { archived?: boolean; keptOption?: SelectAnswer | null },
): void {
  const message = participantAnswerError(field, raw, options);

  if (message) throw validationError(["answers", field._id], message);
}

function canonicalSelectAnswer(
  field: Doc<"participantFields">,
  answer: SelectAnswer | SelectLabelInput,
  keptAnswer: SelectAnswer | null,
): ParticipantAnswerValue {
  if (isSelectLabelInput(answer)) {
    if (keptAnswer && optionLabelKey(answer.unmatchedLabel) === optionLabelKey(keptAnswer.label)) {
      return keptAnswer;
    }

    return null;
  }

  const option = field.options?.find((candidate) => candidate.id === answer.optionId);

  if (option) return { optionId: option.id, label: option.label };

  if (keptAnswer && keptAnswer.optionId === answer.optionId) return keptAnswer;

  return answer;
}

function answerFieldValue(
  field: Doc<"participantFields">,
  raw: AnyParticipantAnswer,
  keptValue?: FieldValues[string],
): FieldValues[string] {
  const kept = keptSelectAnswer(keptValue?.value, field.options);

  const value =
    isSelectAnswer(raw) || isSelectLabelInput(raw)
      ? canonicalSelectAnswer(field, raw, kept)
      : storedAnswerValue(raw);

  return {
    labelSnapshot: field.label,
    typeSnapshot: field.type,
    value,
  };
}

/** Resolve, validate, and snapshot a single Participant Field answer, using `country` for phone parsing and `keptValue` to preserve existing select choices. */
export function validatedAnswerFieldValue(
  field: Doc<"participantFields">,
  raw: AnyParticipantAnswer,
  {
    archived = false,
    keptValue,
    country,
  }: { archived?: boolean; keptValue?: FieldValues[string]; country: string },
): FieldValues[string] {
  const keptOption = keptSelectAnswer(keptValue?.value, field.options);
  const resolved = resolveAnswerString(field, raw, country, keptOption);

  assertParticipantAnswer(field, resolved, { archived, keptOption });

  return answerFieldValue(field, resolved, keptValue);
}

/** Validate and snapshot answers for all `fields` and enforce the combined answer character budget. */
export function buildFieldValuesFromFields(
  fields: Doc<"participantFields">[],
  answers: Record<string, ParticipantAnswerInput>,
  keptValues: FieldValues,
  country: string,
) {
  const fieldValues: FieldValues = {};

  for (const field of fields) {
    fieldValues[field._id] = validatedAnswerFieldValue(field, answers[field._id], {
      keptValue: keptValues[field._id],
      country,
    });
  }

  assertFieldValuesWithinTotal(fieldValues);

  return fieldValues;
}

/** Validate and merge imported row answers over `keptValues` across active and archived `fields`, collecting all field and total-budget errors into one validation failure. */
export function importRowFieldValues(
  fields: Doc<"participantFields">[],
  answers: Record<string, ParticipantAnswerInput>,
  keptValues: FieldValues,
  country: string,
  fieldIdErrors: Iterable<string> = [],
): FieldValues {
  const rowValues: FieldValues = {};
  const errors: string[] = [...fieldIdErrors];

  for (const field of fields) {
    const keptOption = keptSelectAnswer(keptValues[field._id]?.value, field.options);
    const resolved = resolveAnswerString(field, answers[field._id], country, keptOption);
    const archived = !isActiveParticipantField(field);

    const message = participantAnswerError(field, resolved, { archived, keptOption });

    if (message) {
      errors.push(message);
      continue;
    }

    rowValues[field._id] = answerFieldValue(field, resolved, keptValues[field._id]);
  }

  const fieldValues: FieldValues = { ...keptValues, ...rowValues };

  const budgetedValues = Object.entries(fieldValues)
    .filter(([fieldId]) => Object.hasOwn(rowValues, fieldId) || !Object.hasOwn(answers, fieldId))
    .map(([, answer]) => answer?.value);

  if (answersExceedTotal(budgetedValues)) errors.push(PARTICIPANT_ANSWERS_TOTAL_MESSAGE);

  if (errors.length > 0) throw validationError(["answers"], errors.join("; "));

  return fieldValues;
}

/** Reject `fieldValues` with a validation error if combined answer text exceeds the total character budget. */
export function assertFieldValuesWithinTotal(fieldValues: FieldValues): void {
  if (answersExceedTotal(Object.values(fieldValues).map((answer) => answer?.value))) {
    throw validationError(["answers"], PARTICIPANT_ANSWERS_TOTAL_MESSAGE);
  }
}

/** Find an existing Registration for `email` on `event` (excluding `excludeRegistrationId`), or return `null` when multiple Registrations per email are allowed or none exists. */
export async function findConflictingRegistration(
  ctx: MutationCtx,
  event: Doc<"events">,
  email: string,
  excludeRegistrationId?: Id<"registrations">,
): Promise<Doc<"registrations"> | null> {
  if (event.allowMultipleRegistrationsPerEmail) return null;

  let query = ctx.db
    .query("registrations")
    .withIndex("by_event_and_email", (q) => q.eq("eventId", event._id).eq("attendeeEmail", email));

  if (excludeRegistrationId) {
    query = query.filter((q) => q.neq(q.field("_id"), excludeRegistrationId));
  }

  return await query.first();
}

/** Reject with `ConvexError` if `email` already has a conflicting Registration for `event` (excluding `excludeRegistrationId`). */
export async function assertEmailAvailableForEvent(
  ctx: MutationCtx,
  event: Doc<"events">,
  email: string,
  excludeRegistrationId?: Id<"registrations">,
): Promise<void> {
  if (await findConflictingRegistration(ctx, event, email, excludeRegistrationId)) {
    throw new ConvexError("This email is already registered for this event");
  }
}

/** Fetch the single Ticket for `registrationId`, or return `null` if none exists. */
export async function ticketForRegistration(
  ctx: QueryCtx,
  registrationId: Id<"registrations">,
): Promise<Doc<"tickets"> | null> {
  return await ctx.db
    .query("tickets")
    .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
    .unique();
}

/** A Registration document paired with its `ticket` (`null` if missing). */
export type RegistrationWithTicket = Doc<"registrations"> & { ticket: Doc<"tickets"> | null };

/** Attach each Registration's `ticket` (`null` if missing) in input order. */
export async function withTickets(
  ctx: QueryCtx,
  registrations: Doc<"registrations">[],
): Promise<RegistrationWithTicket[]> {
  return await Promise.all(
    registrations.map(async (registration) => ({
      ...registration,
      ticket: await ticketForRegistration(ctx, registration._id),
    })),
  );
}

/** Finalise a Registration by relabelling field snapshots, inserting the Registration and Ticket, updating Event counts (`registeredCount` and optional `heldCount`), syncing field answer counts, and scheduling confirmation, Event, and Capacity notifications. */
export async function confirmRegistration(
  ctx: MutationCtx,
  args: {
    event: Doc<"events">;
    name: string;
    email: string;
    fieldValues: FieldValues;
    fromHold?: boolean;
    amountCents?: number;
  },
): Promise<{ accessToken: string; registrationId: Id<"registrations"> }> {
  const event = await ctx.db.get("events", args.event._id);

  if (!event) throw new ConvexError("Event not found");

  const wasFull = isEventFull(event);
  const fieldValues = await relabelledFieldValues(ctx, event, args.fieldValues);

  const { accessToken, registrationId } = await insertRegistrationWithTicket(ctx, {
    event,
    name: args.name,
    email: args.email,
    fieldValues,
    sendConfirmationEmail: true,
  });

  const heldCount = args.fromHold ? Math.max(0, event.heldCount - 1) : event.heldCount;

  await ctx.db.patch("events", event._id, {
    registeredCount: event.registeredCount + 1,
    heldCount,
    updatedAt: Date.now(),
  });

  await incrementFieldAnswerCountsFromValues(ctx, fieldValues);

  const updated = await ctx.db.get("events", event._id);

  if (updated) {
    await scheduleEventNotification(ctx, {
      orgId: event.orgId,
      kind: "registration.created",
      event: updated,
      person: args.name,
      url: eventDashboardUrl(event._id, "participants"),
    });

    if ((args.amountCents ?? 0) > 0) {
      await scheduleEventNotification(ctx, {
        orgId: event.orgId,
        kind: "payment.received",
        event: updated,
        person: args.name,
        amountCents: args.amountCents,
        url: eventDashboardUrl(event._id, "participants"),
      });
    }

    await notifyCapacityChange(ctx, updated, wasFull);
  }

  return { accessToken, registrationId };
}

async function relabelledFieldValues(
  ctx: MutationCtx,
  event: Doc<"events">,
  fieldValues: FieldValues,
): Promise<FieldValues> {
  const fields = await listParticipantFields(ctx, event._id);
  const fieldsById = new Map(fields.map((field) => [field._id, field]));
  const current: FieldValues = {};

  for (const [rawFieldId, answer] of Object.entries(fieldValues)) {
    const fieldId = ctx.db.normalizeId("participantFields", rawFieldId);
    const field = fieldId ? fieldsById.get(fieldId) : undefined;

    current[rawFieldId] = field ? answerFieldValue(field, answer?.value) : answer;
  }

  return current;
}

/** Insert a Registration, increment its `registrationDays` rollup, create its Ticket with fresh tokens, and optionally schedule the confirmation email. */
export async function insertRegistrationWithTicket(
  ctx: MutationCtx,
  args: {
    event: Doc<"events">;
    name: string;
    email: string;
    fieldValues: FieldValues;
    sendConfirmationEmail: boolean;
  },
): Promise<{
  accessToken: string;
  registrationId: Id<"registrations">;
  ticketId: Id<"tickets">;
}> {
  const now = Date.now();
  const createdDay = await registrationDayAt(ctx, args.event.orgId, now);

  const registrationId = await ctx.db.insert("registrations", {
    eventId: args.event._id,
    attendeeName: args.name,
    attendeeEmail: args.email,
    ...personIndexFields(args.name, args.email, fieldValuesSearchText(args.fieldValues)),
    fieldValues: args.fieldValues,
    createdDay,
    updatedAt: now,
  });

  await countRegistrationDays(ctx, args.event.orgId, [createdDay], 1);

  const accessToken = randomToken();

  const ticketId = await ctx.db.insert("tickets", {
    registrationId,
    eventId: args.event._id,
    accessToken,
    totpSecret: randomToken(),
    checkIns: {},
    hasCheckIn: false,
    updatedAt: now,
  });

  if (args.sendConfirmationEmail) {
    await ctx.scheduler.runAfter(0, internal.communications.emails.sendScheduledConfirmation, {
      accessToken,
    });
  }

  return { accessToken, registrationId, ticketId };
}

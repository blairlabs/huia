import { deliverableNotifications } from "@/convex/notifications/notificationDelivery";
import { listActiveParticipantFields, listParticipantFields } from "@/convex/lib/participantFields";
import { ConvexError } from "convex/values";
import * as Data from "effect/Data";
import * as Equal from "effect/Equal";
import * as Match from "effect/Match";
import * as Result from "effect/Result";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import {
  answerHasValue,
  answersExceedTotal,
  isSelectAnswer,
  isSelectLabelInput,
  keptSelectAnswer,
  PARTICIPANT_ANSWERS_TOTAL_MESSAGE,
  participantAnswerError,
  resolveAnswerString,
  storedAnswerValue,
} from "@/shared/participant-answers";
import type {
  AnyParticipantAnswer,
  ParticipantAnswerInput,
  ParticipantAnswerValue,
  SelectAnswer,
  SelectLabelInput,
} from "@/shared/participant-answers";
import { isActiveParticipantField } from "@/shared/participant-field-state";
import { optionLabelKey } from "@/shared/participant-fields";
import { convexValidationErrorData } from "@/shared/convex-error";
import type { ConvexValidationIssue } from "@/shared/convex-error";
import { shouldNeverHappen } from "@/shared/defects";
import { incrementFieldAnswerCountsFromValues } from "@/convex/lib/participantFieldAnswerCounts";
import { randomToken } from "@/shared/random-token";
import { addRegistrationCounts, readIsEventFull } from "@/convex/lib/registrationCounts";
import {
  countRegistrationDays,
  pickRegistrationDayShard,
  registrationDayAt,
} from "@/convex/lib/registrationDays";
import {
  registrationNotificationKinds,
  scheduleRegistrationNotifications,
} from "@/convex/notifications/notificationTriggers";
import { notifyCapacityChange } from "@/convex/lib/capacityChange";
import { personIndexFields } from "@/convex/lib/tablePages";
import { isPhoneAnswer, phoneAnswerSearchText } from "@/shared/phone";
import type { RegistrationDetails } from "@/shared/registrations";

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

/** Failure returned when Participant Field answers are not accepted, carrying the field issues to show the submitter. */
export class ParticipantAnswersRejectedError extends Data.TaggedError(
  "ParticipantAnswersRejectedError",
)<{
  readonly operation:
    | "validateAndBuildFieldValues"
    | "validatedAnswerFieldValue"
    | "buildFieldValuesFromFields"
    | "importRowFieldValues"
    | "checkFieldValuesWithinTotal";
  readonly reason: "AdminOnlyField" | "InvalidAnswer" | "TotalTooLong" | "InvalidImportRow";
  readonly issues: readonly ConvexValidationIssue[];
  readonly message: string;
}> {}

/** Failure returned when an email already has a Registration for an Event that allows one Registration per email. */
export class EmailAlreadyRegisteredError extends Data.TaggedError("EmailAlreadyRegisteredError")<{
  readonly operation: "checkEmailAvailableForEvent";
  readonly reason: "EmailTaken";
  readonly eventId: Id<"events">;
  readonly registrationId: Id<"registrations">;
  readonly message: string;
}> {}

/** Typed failures returned by the Registration validation helpers. */
export type RegistrationValidationError =
  | ParticipantAnswersRejectedError
  | EmailAlreadyRegisteredError;

function sameAnswer(a: ParticipantAnswerValue, b: ParticipantAnswerValue): boolean {
  return (!answerHasValue(a) && !answerHasValue(b)) || Equal.equals(a, b);
}

type EditedRegistration = Pick<
  Doc<"registrations">,
  "attendeeName" | "attendeeEmail" | "fieldValues"
>;

/** The stored values, among those `replacing` lists, that are neither what the editor was shown nor what `next` would save, or `null` if there are none. */
export function detailsChangedSinceShown(
  stored: EditedRegistration,
  next: EditedRegistration,
  replacing: RegistrationDetails,
): RegistrationDetails | null {
  const changed: RegistrationDetails = {};

  for (const key of ["attendeeName", "attendeeEmail"] as const) {
    if (replacing[key] === undefined || stored[key] === replacing[key]) continue;

    if (stored[key] !== next[key]) changed[key] = stored[key];
  }

  for (const [fieldId, shown] of Object.entries(replacing.answers ?? {})) {
    const current = stored.fieldValues[fieldId]?.value ?? null;
    const saving = next.fieldValues[fieldId]?.value ?? null;

    if (sameAnswer(current, shown) || sameAnswer(current, saving)) continue;

    changed.answers = { ...changed.answers, [fieldId]: current };
  }

  return Object.keys(changed).length > 0 ? changed : null;
}

/** Translate a rejected Registration edit or submission into the `ConvexError` that rejects the request. */
export function registrationRejection(error: RegistrationValidationError) {
  return Match.valueTags(error, {
    ParticipantAnswersRejectedError: (rejected) =>
      new ConvexError(convexValidationErrorData([...rejected.issues])),
    EmailAlreadyRegisteredError: () =>
      new ConvexError("This email is already registered for this event. Use a different email."),
  });
}

/** Translate rejected answers into the reason shown on a failed CSV import row. */
export function participantAnswersRejectionReason(error: ParticipantAnswersRejectedError): string {
  return error.issues.map((issue) => issue.message).join("; ");
}

function rejectedAnswers(
  operation: ParticipantAnswersRejectedError["operation"],
  reason: ParticipantAnswersRejectedError["reason"],
  path: ConvexValidationIssue["path"],
  detail: string,
): Result.Result<never, ParticipantAnswersRejectedError> {
  return Result.fail(
    new ParticipantAnswersRejectedError({
      operation,
      reason,
      issues: [{ path, message: detail }],
      message: `The Participant Field answers were rejected (${reason} at ${path.join(".")}): ${detail}.`,
    }),
  );
}

/**
 * Validate visitor-submitted answers against active non-admin Participant Fields for `event` and build a `FieldValues` map within the total character limit.
 *
 * @returns `ParticipantAnswersRejectedError` when an admin-only field is answered, an answer is invalid, or the answers exceed the total character limit.
 */
export async function validateAndBuildFieldValues(
  ctx: MutationCtx,
  event: Doc<"events">,
  answers: Record<string, ParticipantAnswerInput>,
  country: string,
  keptValues: FieldValues = {},
): Promise<Result.Result<FieldValues, ParticipantAnswersRejectedError>> {
  const fields = await listActiveParticipantFields(ctx, event._id);

  for (const field of fields) {
    if (field.filledBy === "admin" && Object.hasOwn(answers, field._id)) {
      return rejectedAnswers(
        "validateAndBuildFieldValues",
        "AdminOnlyField",
        ["answers", field._id],
        "Only an admin can fill this field. Leave it blank.",
      );
    }
  }

  return buildFieldValuesFromFields(
    fields.filter((field) => field.filledBy !== "admin"),
    answers,
    keptValues,
    country,
  );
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

/**
 * Resolve, validate, and snapshot a single Participant Field answer, using `country` for phone parsing and `keptValue` to preserve existing select choices.
 *
 * @returns `ParticipantAnswersRejectedError` when the answer is not valid for the field.
 */
export function validatedAnswerFieldValue(
  field: Doc<"participantFields">,
  raw: AnyParticipantAnswer,
  {
    archived = false,
    keptValue,
    country,
  }: { archived?: boolean; keptValue?: FieldValues[string]; country: string },
): Result.Result<FieldValues[string], ParticipantAnswersRejectedError> {
  const keptOption = keptSelectAnswer(keptValue?.value, field.options);
  const resolved = resolveAnswerString(field, raw, country, keptOption);
  const problem = participantAnswerError(field, resolved, { archived, keptOption });

  if (problem) {
    return rejectedAnswers(
      "validatedAnswerFieldValue",
      "InvalidAnswer",
      ["answers", field._id],
      problem,
    );
  }

  return Result.succeed(answerFieldValue(field, resolved, keptValue));
}

/**
 * Validate and snapshot answers for all `fields` and enforce the combined answer character budget.
 *
 * @returns `ParticipantAnswersRejectedError` for the first invalid answer, or when the answers exceed the total character limit.
 */
export function buildFieldValuesFromFields(
  fields: Doc<"participantFields">[],
  answers: Record<string, ParticipantAnswerInput>,
  keptValues: FieldValues,
  country: string,
): Result.Result<FieldValues, ParticipantAnswersRejectedError> {
  const fieldValues: FieldValues = {};

  for (const field of fields) {
    const value = validatedAnswerFieldValue(field, answers[field._id], {
      keptValue: keptValues[field._id],
      country,
    });

    if (Result.isFailure(value)) return Result.fail(value.failure);

    fieldValues[field._id] = value.success;
  }

  const withinTotal = checkFieldValuesWithinTotal(fieldValues);

  return Result.isFailure(withinTotal)
    ? Result.fail(withinTotal.failure)
    : Result.succeed(fieldValues);
}

/**
 * Validate and merge imported row answers over `keptValues` across active and archived `fields`, collecting all field and total-budget errors into one failure.
 *
 * @returns `ParticipantAnswersRejectedError` listing every field problem in `fieldIdErrors` and the row's answers.
 */
export function importRowFieldValues(
  fields: Doc<"participantFields">[],
  answers: Record<string, ParticipantAnswerInput>,
  keptValues: FieldValues,
  country: string,
  fieldIdErrors: Iterable<string> = [],
): Result.Result<FieldValues, ParticipantAnswersRejectedError> {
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

  if (errors.length > 0) {
    return rejectedAnswers(
      "importRowFieldValues",
      "InvalidImportRow",
      ["answers"],
      errors.join("; "),
    );
  }

  return Result.succeed(fieldValues);
}

/**
 * Check that the combined answer text in `fieldValues` fits the total character budget.
 *
 * @returns `ParticipantAnswersRejectedError` when the answers exceed the total character limit.
 */
export function checkFieldValuesWithinTotal(
  fieldValues: FieldValues,
): Result.Result<void, ParticipantAnswersRejectedError> {
  if (!answersExceedTotal(Object.values(fieldValues).map((answer) => answer?.value))) {
    return Result.void;
  }

  return rejectedAnswers(
    "checkFieldValuesWithinTotal",
    "TotalTooLong",
    ["answers"],
    PARTICIPANT_ANSWERS_TOTAL_MESSAGE,
  );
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

/**
 * Check that `email` has no conflicting Registration for `event` (excluding `excludeRegistrationId`).
 *
 * @returns `EmailAlreadyRegisteredError` when another Registration already uses the email.
 */
export async function checkEmailAvailableForEvent(
  ctx: MutationCtx,
  event: Doc<"events">,
  email: string,
  excludeRegistrationId?: Id<"registrations">,
): Promise<Result.Result<void, EmailAlreadyRegisteredError>> {
  const conflict = await findConflictingRegistration(ctx, event, email, excludeRegistrationId);

  if (!conflict) return Result.void;

  return Result.fail(
    new EmailAlreadyRegisteredError({
      operation: "checkEmailAvailableForEvent",
      reason: "EmailTaken",
      eventId: event._id,
      registrationId: conflict._id,
      message: `The email is already used by Registration ${conflict._id} on this Event.`,
    }),
  );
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

/**
 * Finalise a Registration by relabelling field snapshots, inserting the Registration and Ticket, adding to the Event's `eventRegistrationCounts` rows (`registeredCount`, `heldCount` when it fills a Seat hold, and `waitlistCount` when the person was on the Waitlist) without writing the Event, syncing field answer counts, and scheduling confirmation, Event, and Capacity notifications.
 *
 * @throws {Error} A defect when `args.event` no longer exists; every caller reads it earlier in the same transaction.
 */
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

  if (!event)
    return shouldNeverHappen("confirmRegistration runs on an Event read in the same transaction");

  const [wasFull, fieldValues] = await Promise.all([
    readIsEventFull(ctx, event),
    relabelledFieldValues(ctx, event, args.fieldValues),
  ]);

  const { accessToken, registrationId, leftWaitlistCount } = await insertRegistrationWithTicket(
    ctx,
    {
      event,
      name: args.name,
      email: args.email,
      fieldValues,
      confirmationEmailDelayMs: 0,
    },
  );

  await addRegistrationCounts(ctx, event._id, {
    registeredCount: 1,
    heldCount: args.fromHold ? -1 : 0,
    waitlistCount: -leftWaitlistCount,
  });
  await incrementFieldAnswerCountsFromValues(ctx, fieldValues);

  await notifyRegistration(ctx, event, { person: args.name, amountCents: args.amountCents });

  await notifyCapacityChange(ctx, event, wasFull);

  return { accessToken, registrationId };
}

/**
 * Schedule the Registration and Payment Notifications. A capacity-limited Event's transaction already read its counts for the Capacity check, so it builds them here.
 * An unlimited Event's Registration reads no count rows, so concurrent ones rarely conflict; reading them all for the message would undo that, so it queues `notifications.registrationNotification.send` to read them a moment later.
 */
async function notifyRegistration(
  ctx: MutationCtx,
  event: Doc<"events">,
  facts: { person: string; amountCents?: number },
): Promise<void> {
  if (event.capacity > 0) {
    await scheduleRegistrationNotifications(ctx, event, facts);

    return;
  }

  const kinds = registrationNotificationKinds(facts.amountCents);

  const deliverable = await Promise.all(
    kinds.map(async (kind) => await deliverableNotifications(ctx, event.orgId, kind)),
  );

  if (deliverable.every((notifications) => notifications.length === 0)) return;

  await ctx.scheduler.runAfter(0, internal.notifications.registrationNotification.send, {
    ...facts,
    eventId: event._id,
    timestamp: Date.now(),
  });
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

/**
 * Delete the Waitlist Entry for `email` on an Event, if there is one, because the person now has a Ticket. An email already queued for the entry is then not sent.
 *
 * @returns The number of entries deleted, which the caller takes off `waitlistCount` with `addRegistrationCounts`, in the same call as its other count changes so it writes one row.
 */
export async function deleteWaitlistEntryFor(
  ctx: MutationCtx,
  eventId: Id<"events">,
  email: string,
): Promise<0 | 1> {
  const entry = await ctx.db
    .query("waitlistEntries")
    .withIndex("by_event_and_email", (q) => q.eq("eventId", eventId).eq("email", email))
    .unique();

  if (!entry) return 0;

  await ctx.db.delete("waitlistEntries", entry._id);

  return 1;
}

/** Insert a Registration, increment its `registrationDays` rollup, create its Ticket with fresh tokens, delete the person's Waitlist Entry, and optionally schedule the confirmation email. The caller adds `registeredCount` and takes `leftWaitlistCount` off `waitlistCount`. */
export async function insertRegistrationWithTicket(
  ctx: MutationCtx,
  args: {
    event: Doc<"events">;
    name: string;
    email: string;
    fieldValues: FieldValues;
    /** How long to wait before sending the confirmation email, or `null` to send none. */
    confirmationEmailDelayMs: number | null;
  },
): Promise<{
  accessToken: string;
  registrationId: Id<"registrations">;
  ticketId: Id<"tickets">;
  leftWaitlistCount: 0 | 1;
}> {
  const now = Date.now();
  const createdDay = await registrationDayAt(ctx, args.event.orgId, now);
  const createdDayShard = pickRegistrationDayShard();

  const registrationId = await ctx.db.insert("registrations", {
    eventId: args.event._id,
    attendeeName: args.name,
    attendeeEmail: args.email,
    ...personIndexFields(args.name, args.email, fieldValuesSearchText(args.fieldValues)),
    fieldValues: args.fieldValues,
    createdDay,
    createdDayShard,
    updatedAt: now,
  });

  await countRegistrationDays(ctx, args.event.orgId, [{ createdDay, createdDayShard }], 1);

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

  const leftWaitlistCount = await deleteWaitlistEntryFor(ctx, args.event._id, args.email);

  if (args.confirmationEmailDelayMs !== null) {
    await ctx.scheduler.runAfter(
      args.confirmationEmailDelayMs,
      internal.communications.emails.sendScheduledConfirmation,
      { accessToken },
    );
  }

  return { accessToken, registrationId, ticketId, leftWaitlistCount };
}

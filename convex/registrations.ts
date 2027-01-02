import type { FunctionArgs, PaginationOptions, PaginationResult } from "convex/server";
import { auditActor } from "@/convex/lib/auditLog";
import { spotsRemaining } from "@/shared/seats";
import { isActiveParticipantField } from "@/shared/participant-field-state";
import { orgCountry } from "@/shared/phone";
import { v, ConvexError } from "convex/values";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { parseJson } from "@/shared/json";
import { paginationOptsValidator } from "convex/server";
import { z } from "zod";
import { internal } from "@/convex/_generated/api";
import { internalMutation, internalQuery } from "@/convex/_generated/server";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "@/convex/_generated/server";
import {
  memberAction,
  bulkMemberMutation,
  memberMutation,
  memberQuery,
  verifiedSubmissionAction,
  zMemberMutation,
} from "@/convex/lib/functions";
import schema from "@/convex/schema";
import { participantAnswers } from "@/convex/tables/events";
import { paginator } from "convex-helpers/server/pagination";
import { stream } from "convex-helpers/server/stream";
import {
  checkVerificationCodeFor,
  consumeVerificationCode,
  usedVerificationCodeRejected,
} from "@/convex/lib/verificationCodes";
import type { VerificationCodeRejected } from "@/convex/lib/verificationCodes";
import { verificationCodeSchema } from "@/shared/verification-code";
import type { MemberContext } from "@/convex/lib/auth";
import { countRegistrationDays } from "@/convex/lib/registrationDays";
import { keptCents } from "@/convex/checkouts/revenue";
import { countCheckIns } from "@/convex/lib/checkInCounts";
import {
  addRegistrationCounts,
  readIsEventFull,
  removedRegistrationCounts,
  withRegistrationCounts,
} from "@/convex/lib/registrationCounts";
import type { TicketCheckInCountChange } from "@/convex/lib/checkInCounts";
import { listParticipantFields } from "@/convex/lib/participantFields";
import {
  assertOrgOwnership,
  getEventWithMembership,
  requireEventWithMembership,
  requirePublicEventBySlug,
} from "@/convex/lib/events";
import { isOpenStatus } from "@/shared/event-status";
import {
  checkInTicket,
  ticketCheckInRefusalMessage,
  undoTicketCheckIn,
} from "@/convex/lib/checkIn";
import type { TicketCheckInError } from "@/convex/lib/checkIn";
import {
  answerConfirmationResendFailure,
  confirmationFailureMessage,
  confirmationResendFailureMessage,
  reserveConfirmationResend,
  sendConfirmationResend,
} from "@/convex/lib/confirmationResends";
import type { ConfirmationResendTarget } from "@/convex/lib/confirmationResends";
import { emailSuppressionMessage } from "@/shared/email-suppression";
import type { ConfirmationSendResult } from "@/shared/confirmation-email";
import {
  assertTablePageSize,
  emptyPage,
  paginateToExactEnd,
  personIndexFields,
  personSearchText,
  searchableTerm,
} from "@/convex/lib/tablePages";
import {
  checkInFilterSchema,
  participantSortSchema,
  sessionCheckInFilterSchema,
  sortOrderSchema,
} from "@/shared/table-page";
import type { CheckInFilter, ParticipantSort } from "@/shared/table-page";
import {
  activeSessionCheckInRules,
  findCheckInSession,
  hasAnyTicketCheckIn,
  isCheckInSessionDeleting,
  isMultiSessionEvent,
  isTicketCheckedInForSession,
  matchesSessionCheckInRules,
} from "@/shared/check-in-sessions";
import type { SessionCheckInRule } from "@/shared/check-in-sessions";
import { MAX_PARTICIPANT_FIELDS_TOTAL } from "@/shared/limits";
import { answerHasValue, participantAnswersSchema } from "@/shared/participant-answers";
import { updateRegistrationArgs } from "@/shared/registrations";
import { personEmailSchema, personNameSchema, personSchema } from "@/shared/person";
import { zodToConvex } from "convex-helpers/server/zod4";
import { firstZodIssueMessage, parseOrThrow, zInternalMutation } from "@/convex/lib/zodMutations";
import { retryWriteConflicts } from "@/convex/lib/writeConflicts";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { allowlistGate, runWithAllowlist } from "@/convex/lib/allowlist";
import type { AllowlistRefusal } from "@/shared/allowlist";
import { reclaimLapsedHolds, reserveSeats } from "@/convex/lib/capacity";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import { notifyCapacityChange } from "@/convex/lib/capacityChange";
import {
  checkEmailAvailableForEvent,
  checkFieldValuesWithinTotal,
  detailsChangedSinceShown,
  findConflictingRegistration,
  confirmRegistration,
  importRowFieldValues,
  deleteWaitlistEntryFor,
  insertRegistrationWithTicket,
  participantAnswersRejectionReason,
  registrationRejection,
  ticketForRegistration,
  validateAndBuildFieldValues,
  validatedAnswerFieldValue,
  withTickets,
  fieldValuesSearchText,
} from "@/convex/lib/registrations";
import type { FieldValues, RegistrationWithTicket } from "@/convex/lib/registrations";
import {
  answerCountDeltasFromChange,
  answerCountDeltasFromValues,
  applyFieldAnswerCountDeltas,
  mergeFieldAnswerDeltas,
  syncFieldAnswerCountsOnUpdate,
} from "@/convex/lib/participantFieldAnswerCounts";
import { reserveImportEmailDelays } from "@/convex/lib/importEmailPacing";
import type { FieldAnswerDelta } from "@/convex/lib/participantFieldAnswerCounts";
import { casesHandled } from "@/shared/defects";

const IMPORT_BATCH_LIMIT = 50;
const EXPORT_SELECTED_LIMIT = 500;
const EXPORT_PAGE_LIMIT = 500;
const CHECK_IN_SEARCH_LIMIT = 20;
const FILTERED_PAGE_MAX_ROWS_READ = 2_000;

function fieldNotFoundMessage(fieldId: string): string {
  return `Field not found: ${fieldId}`;
}

/**
 * Internal mutation that verifies a free public Registration submission (Open Event, Verification code, Allowlist, Capacity seat reservation) and creates the Registration and Ticket.
 *
 * @throws {ConvexError} When the Event is closed or paid, or the Participant Field answers are rejected; the field issues travel as Convex validation error data.
 */
export const completeRegistration = zInternalMutation({
  args: z.object({
    eventSlug: z.string(),
    attendeeName: personNameSchema,
    attendeeEmail: personEmailSchema,
    answers: participantAnswersSchema,
    verificationCode: verificationCodeSchema,
    verificationRequest: z.string(),
    allowlistRevision: z.number().nullable(),
  }),
  handler: async (ctx, { allowlistRevision, ...args }) => {
    const { event, org } = await requirePublicEventBySlug(ctx, args.eventSlug);

    if (!isOpenStatus(event.status)) {
      throw new ConvexError("Registration is closed for this event");
    }

    if (event.ticketPriceCents > 0) {
      throw new ConvexError("This event requires payment; use checkout");
    }

    const check = await checkVerificationCodeFor(
      ctx,
      {
        eventId: event._id,
        email: args.attendeeEmail,
        code: args.verificationCode,
        request: args.verificationRequest,
      },
      "registration",
    );

    if (check.kind === "code-rejected") return check;

    if (check.kind === "replayed") {
      const { registrationId } = check.outcome;
      const reg = await ctx.db.get("registrations", registrationId);

      const ticket =
        reg?.attendeeEmail === args.attendeeEmail
          ? await ticketForRegistration(ctx, registrationId)
          : null;

      if (!ticket) return usedVerificationCodeRejected();

      return { kind: "registered" as const, accessToken: ticket.accessToken, registrationId };
    }

    if (await findConflictingRegistration(ctx, event, args.attendeeEmail)) {
      return { kind: "already-registered" as const };
    }

    const gate = await allowlistGate(
      ctx,
      event,
      args.attendeeEmail,
      check.verificationCodeId,
      allowlistRevision,
    );

    if (gate) return gate;

    const fieldValues = await validateAndBuildFieldValues(
      ctx,
      event,
      args.answers,
      orgCountry(org),
    );

    if (Result.isFailure(fieldValues)) throw registrationRejection(fieldValues.failure);

    if (!(await reserveSeats(ctx, event))) return { kind: "full" as const };

    const registered = await confirmRegistration(ctx, {
      event,
      name: args.attendeeName,
      email: args.attendeeEmail,
      fieldValues: fieldValues.success,
    });

    await consumeVerificationCode(ctx, check.verificationCodeId, {
      flow: "registration",
      registrationId: registered.registrationId,
    });

    return { kind: "registered" as const, ...registered };
  },
});

type RegisterResult =
  | VerificationCodeRejected
  | AllowlistRefusal
  | { kind: "already-registered" }
  | { kind: "full" }
  | { kind: "registered"; accessToken: string; registrationId: Id<"registrations"> };

/** Public verified action that evaluates the Organisation's Allowlist if configured and completes a free Event Registration. */
export const register = verifiedSubmissionAction({
  args: {
    eventSlug: v.string(),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    answers: participantAnswers,
    verificationCode: v.string(),
    verificationRequest: v.string(),
  },
  emailArg: "attendeeEmail",
  handler: async (ctx, args): Promise<RegisterResult> =>
    await runConvexAction(
      runWithAllowlist(
        ctx,
        async (allowlistRevision) =>
          await ctx.runMutation(internal.registrations.completeRegistration, {
            ...args,
            allowlistRevision,
          }),
      ),
      casesHandled,
    ),
});

const SCOPED_CURSOR_PREFIX = "huia-reg-v1:";
const scopedCursorPayloadSchema = z.tuple([z.string(), z.string()]);

type TicketFilterIndex = "has_true" | "has_false" | "all";

function ticketFilterIndex(
  checkIn: CheckInFilter | undefined,
  requiresCheckedIn: boolean,
): TicketFilterIndex {
  if (requiresCheckedIn || checkIn === "checked-in") return "has_true";

  if (checkIn === "not-checked-in") return "has_false";

  return "all";
}

function listPageCursorScope(
  eventId: Id<"events">,
  sort: ParticipantSort,
  order: "asc" | "desc",
  checkIn: CheckInFilter | undefined,
  sessionRules: readonly SessionCheckInRule[],
): string {
  if (sessionRules.length === 0) {
    return checkIn ? `${eventId}:has:${checkIn}:${order}` : `${eventId}:reg:${sort}:${order}`;
  }

  const requiresCheckedIn = sessionRules.some((rule) => rule.status === "checked-in");
  const index = ticketFilterIndex(checkIn, requiresCheckedIn);
  const rulesKey = sessionRules.map((rule) => `${rule.sessionId}=${rule.status}`).join(",");

  return `${eventId}:sess:${index}:${order}:${rulesKey}`;
}

function unwrapListPageCursor(cursor: string | null, expectedScope: string): string | null {
  if (cursor === null || !cursor.startsWith(SCOPED_CURSOR_PREFIX)) return null;

  const json = parseJson(cursor.slice(SCOPED_CURSOR_PREFIX.length));

  if (Result.isFailure(json)) return null;

  const parsed = scopedCursorPayloadSchema.safeParse(json.success);

  if (!parsed.success) return null;

  const [scope, rawCursor] = parsed.data;

  return scope === expectedScope ? rawCursor : null;
}

function wrapListPageCursor(cursor: string, scope: string): string {
  if (!cursor) return cursor;

  return `${SCOPED_CURSOR_PREFIX}${JSON.stringify([scope, cursor])}`;
}

function wrapListPageResult<T>(
  result: PaginationResult<unknown>,
  page: T[],
  scope: string,
): PaginationResult<T> {
  return {
    page,
    isDone: result.isDone,
    continueCursor: wrapListPageCursor(result.continueCursor, scope),
  };
}

/** Paginates an Event's Registrations with their Tickets, supporting sorting by name, email, or registration order and filtering by overall or per-Check-in-session Check-in status; filtering requires the registration-order sort. */
export const listPage = memberQuery({
  permission: "participants:read",
  args: {
    eventId: v.id("events"),
    sort: zodToConvex(participantSortSchema),
    order: zodToConvex(sortOrderSchema),
    checkIn: v.optional(zodToConvex(checkInFilterSchema)),
    sessionCheckIn: v.optional(zodToConvex(sessionCheckInFilterSchema)),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { eventId, sort, order, checkIn, sessionCheckIn, paginationOpts }) => {
    const event = await requireEventWithMembership(ctx, eventId);
    assertTablePageSize(paginationOpts);

    if (paginationOpts.endCursor !== undefined && paginationOpts.endCursor !== null) {
      throw new ConvexError("Cursor ranges are not supported for participants pagination");
    }

    const sessionRules = isMultiSessionEvent(event)
      ? activeSessionCheckInRules(event.checkInSessions, sessionCheckIn)
      : [];

    const scope = listPageCursorScope(eventId, sort, order, checkIn, sessionRules);

    const effectivePaginationOpts = {
      ...paginationOpts,
      cursor: unwrapListPageCursor(paginationOpts.cursor, scope),
      endCursor: undefined,
    };

    if (checkIn || sessionRules.length > 0) {
      if (sort !== "registered") {
        throw new ConvexError("Only Registered can sort while filtering by check-in");
      }

      if (sessionRules.length === 0 && checkIn) {
        const hasCheckIn = checkIn === "checked-in";

        const tickets = await paginateToExactEnd(
          (opts) =>
            paginator(ctx.db, schema)
              .query("tickets")
              .withIndex("by_event_and_has_check_in", (q) =>
                q.eq("eventId", eventId).eq("hasCheckIn", hasCheckIn),
              )
              .order(order)
              .paginate(opts),
          effectivePaginationOpts,
        );

        return wrapListPageResult(tickets, await registrationsForTickets(ctx, tickets.page), scope);
      }

      const requiresCheckedIn = sessionRules.some((rule) => rule.status === "checked-in");

      if (checkIn === "not-checked-in" && requiresCheckedIn) {
        return emptyPage<RegistrationWithTicket>();
      }

      const ticketStream = filteredTicketStream(ctx, eventId, order, checkIn, requiresCheckedIn);

      const filtered = ticketStream.filterWith((ticket) =>
        Promise.resolve(matchesSessionCheckInRules(ticket.checkIns, sessionRules)),
      );

      const maximumRowsRead = Math.min(
        effectivePaginationOpts.maximumRowsRead ?? FILTERED_PAGE_MAX_ROWS_READ,
        FILTERED_PAGE_MAX_ROWS_READ,
      );

      const tickets = await filtered.paginate({ ...effectivePaginationOpts, maximumRowsRead });

      const exactTickets =
        !tickets.isDone && tickets.page.length === effectivePaginationOpts.numItems
          ? await (async () => {
              const next = await filtered.paginate({
                numItems: 1,
                cursor: tickets.continueCursor,
                maximumRowsRead: Math.min(maximumRowsRead, 200),
                maximumBytesRead: effectivePaginationOpts.maximumBytesRead,
              });

              return next.isDone && next.page.length === 0 ? { ...tickets, isDone: true } : tickets;
            })()
          : tickets;

      return wrapListPageResult(
        exactTickets,
        await registrationsForTickets(ctx, exactTickets.page),
        scope,
      );
    }

    const registrations = await paginateToExactEnd(
      (opts) => registrationsSortedBy(ctx, eventId, sort).order(order).paginate(opts),
      effectivePaginationOpts,
    );

    return wrapListPageResult(registrations, await withTickets(ctx, registrations.page), scope);
  },
});

/** Paginates full-text search matches across an Event's Registrations with their Tickets, returning an empty page when the search term is blank. */
export const searchPage = memberQuery({
  permission: "participants:read",
  args: { eventId: v.id("events"), term: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { eventId, term, paginationOpts }) => {
    await requireEventWithMembership(ctx, eventId);
    assertTablePageSize(paginationOpts);
    const search = searchableTerm(term);

    if (!search) return emptyPage<RegistrationWithTicket>();

    const registrations = await ctx.db
      .query("registrations")
      .withSearchIndex("search_text", (q) => q.search("searchText", search).eq("eventId", eventId))
      .paginate(paginationOpts);

    return { ...registrations, page: await withTickets(ctx, registrations.page) };
  },
});

/** Searches an Event's Registrations by text, returning up to 20 matches with their Tickets. */
export const searchForEvent = memberQuery({
  permission: "participants:read",
  args: { eventId: v.id("events"), term: v.string() },
  handler: async (ctx, { eventId, term }) => {
    await requireEventWithMembership(ctx, eventId);
    const search = searchableTerm(term);

    if (!search) return [];

    const matches = await ctx.db
      .query("registrations")
      .withSearchIndex("search_text", (q) => q.search("searchText", search).eq("eventId", eventId))
      .take(CHECK_IN_SEARCH_LIMIT);

    return await withTickets(ctx, matches);
  },
});

/** Searches an Event's Registrations by text for Check-in lookup, returning up to 20 matches with Ticket restriction status and active Check-in session state. */
export const searchForCheckIn = memberQuery({
  permission: "check-in:read",
  args: { eventId: v.id("events"), term: v.string() },
  handler: async (ctx, { eventId, term }) => {
    const event = await requireEventWithMembership(ctx, eventId);
    const search = searchableTerm(term);

    if (!search) return [];

    const matches = await ctx.db
      .query("registrations")
      .withSearchIndex("search_text", (q) => q.search("searchText", search).eq("eventId", eventId))
      .take(CHECK_IN_SEARCH_LIMIT);

    return await Promise.all(
      matches.map(async (registration) => {
        const ticket = await ticketForRegistration(ctx, registration._id);

        return {
          _id: registration._id,
          attendeeName: registration.attendeeName,
          attendeeEmail: registration.attendeeEmail,
          ticket: ticket
            ? {
                _id: ticket._id,
                restriction: ticket.restriction ? { kind: ticket.restriction.kind } : null,
                activeSessionCheckedIn: isTicketCheckedInForSession(
                  ticket.checkIns,
                  event.activeCheckInSessionId,
                ),
              }
            : null,
        };
      }),
    );
  },
});

/** Returns which of the given Check-ins an Event has no record of. `attendeeName` is `null` when it has no such Ticket: a scanned code can name anything, so `ticketId` is a plain string. */
export const missingCheckIns = memberQuery({
  permission: "check-in:read",
  args: {
    eventId: v.id("events"),
    checkIns: v.array(v.object({ ticketId: v.string(), sessionId: v.string() })),
  },
  handler: async (ctx, { eventId, checkIns }) => {
    await requireEventWithMembership(ctx, eventId);

    const missing = await Promise.all(
      checkIns.map(async (checkIn) => {
        const id = ctx.db.normalizeId("tickets", checkIn.ticketId);
        const ticket = id ? await ctx.db.get("tickets", id) : null;

        if (ticket?.eventId !== eventId) return [{ ...checkIn, attendeeName: null }];

        if (isTicketCheckedInForSession(ticket.checkIns, checkIn.sessionId)) return [];
        const registration = await ctx.db.get("registrations", ticket.registrationId);

        return [{ ...checkIn, attendeeName: registration?.attendeeName ?? null }];
      }),
    );

    return missing.flat();
  },
});

const registrationPageConfig = {
  args: {
    eventId: v.id("events"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (
    ctx: QueryCtx & MemberContext,
    { eventId, paginationOpts }: { eventId: Id<"events">; paginationOpts: PaginationOptions },
  ) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return emptyPage<Doc<"registrations">>();

    if (paginationOpts.numItems > EXPORT_PAGE_LIMIT) {
      throw new ConvexError(`Cannot export more than ${EXPORT_PAGE_LIMIT} registrations at once`);
    }

    return await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .order("asc")
      .paginate(paginationOpts);
  },
};

/** Paginates an Event's Registrations in registration order (up to 500 per page) shaped for Badge printing. */
export const badgePage = memberQuery({
  args: registrationPageConfig.args,
  permission: "badges:manage",
  handler: async (ctx, args) => {
    const entries = await registrationPageConfig.handler(ctx, args);

    return { ...entries, page: entries.page.map(registrationBadgeRow) };
  },
});

/** Paginates an Event's Registrations in registration order (up to 500 per page) for Door list generation, projecting selected Participant Field answers and Ticket restriction status. */
export const doorListPage = memberQuery({
  args: {
    ...registrationPageConfig.args,
    fieldIds: v.array(v.id("participantFields")),
  },
  permission: "participants:read",
  handler: async (ctx, args) => {
    if (args.fieldIds.length > MAX_PARTICIPANT_FIELDS_TOTAL) {
      throw new ConvexError("Too many participant fields selected");
    }

    const entries = await registrationPageConfig.handler(ctx, args);
    const selectedFieldIds = new Set<string>(args.fieldIds);

    return {
      ...entries,
      page: await Promise.all(
        entries.page.map(async (registration) => {
          const ticket = await ticketForRegistration(ctx, registration._id);

          return {
            _id: registration._id,
            attendeeName: registration.attendeeName,
            attendeeEmail: registration.attendeeEmail,
            fieldValues: Object.fromEntries(
              Object.entries(registration.fieldValues).filter(([fieldId]) =>
                selectedFieldIds.has(fieldId),
              ),
            ),
            ticketRestriction: ticket?.restriction ? { kind: ticket.restriction.kind } : null,
          };
        }),
      ),
    };
  },
});

/** Paginates an Event's Registrations in registration order (up to 500 per page) for CSV export with Check-in and payment details. */
export const exportPage = memberQuery({
  args: registrationPageConfig.args,
  permission: "participants:read",
  handler: async (ctx, args) => {
    const entries = await registrationPageConfig.handler(ctx, args);

    return {
      ...entries,
      page: await Promise.all(entries.page.map((entry) => registrationExportRow(ctx, entry))),
    };
  },
});

const registrationsByIdsConfig = {
  args: {
    eventId: v.id("events"),
    registrationIds: v.array(v.id("registrations")),
  },
  handler: async (
    ctx: QueryCtx & MemberContext,
    { eventId, registrationIds }: { eventId: Id<"events">; registrationIds: Id<"registrations">[] },
  ) => {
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

      rows.push(reg);
    }

    return rows;
  },
};

/** Fetches up to 500 selected Registrations for an Event shaped for Badge printing, skipping missing IDs. */
export const badgesByRegistrationIds = memberQuery({
  args: registrationsByIdsConfig.args,
  permission: "badges:manage",
  handler: async (ctx, args) =>
    (await registrationsByIdsConfig.handler(ctx, args)).map(registrationBadgeRow),
});

/** Fetches up to 500 selected Registrations for an Event shaped for CSV export with Check-in and payment details, skipping missing IDs. */
export const exportByIds = memberQuery({
  args: registrationsByIdsConfig.args,
  permission: "participants:read",
  handler: async (ctx, args) => {
    const entries = await registrationsByIdsConfig.handler(ctx, args);

    return await Promise.all(entries.map((entry) => registrationExportRow(ctx, entry)));
  },
});

/** Bulk-updates Participant Field answers for up to 500 Registrations matched by registration ID, aborting all updates if any row fails validation. */
export const importByRegistrationId = bulkMemberMutation({
  permission: "participants:manage",
  audit: { action: "Updated registration answers", table: "registrations" },
  args: {
    eventId: v.id("events"),
    rows: v.array(
      v.object({
        rowNumber: v.number(),
        registrationId: v.string(),
        answers: participantAnswers,
      }),
    ),
  },
  handler: async (ctx, { eventId, rows }) => {
    await requireEventWithMembership(ctx, eventId);

    if (rows.length > EXPORT_SELECTED_LIMIT) {
      throw new ConvexError(
        `Cannot update more than ${EXPORT_SELECTED_LIMIT} registrations at once`,
      );
    }

    const fields = await listParticipantFields(ctx, eventId);

    const fieldsById = new Map<string, (typeof fields)[number]>(
      fields.map((field) => [field._id, field]),
    );

    const failed: { rowNumber: number; email: string; reason: string }[] = [];
    const candidates: { reg: Doc<"registrations">; fieldValues: FieldValues }[] = [];
    const seen = new Set<Id<"registrations">>();
    const country = orgCountry(ctx.org);

    for (const row of rows) {
      const rejectRow = (reason: string) => {
        failed.push({ rowNumber: row.rowNumber, email: "", reason });
      };

      const id = ctx.db.normalizeId("registrations", row.registrationId.trim());
      const reg = id ? await ctx.db.get("registrations", id) : null;

      if (!reg || reg.eventId !== eventId) {
        rejectRow(
          row.registrationId.trim() ? "Unknown registration ID" : "Missing registration ID",
        );
        continue;
      }

      if (seen.has(reg._id)) {
        rejectRow("Duplicate registration ID in CSV");
        continue;
      }

      seen.add(reg._id);

      const rowFields: (typeof fields)[number][] = [];
      const rowFieldIdErrors: string[] = [];

      for (const fieldId of Object.keys(row.answers)) {
        const field = fieldsById.get(fieldId);

        if (field) rowFields.push(field);
        else rowFieldIdErrors.push(fieldNotFoundMessage(fieldId));
      }

      const fieldValues = importRowFieldValues(
        rowFields,
        row.answers,
        reg.fieldValues,
        country,
        rowFieldIdErrors,
      );

      if (Result.isFailure(fieldValues)) {
        rejectRow(participantAnswersRejectionReason(fieldValues.failure));
        continue;
      }

      candidates.push({ reg, fieldValues: fieldValues.success });
    }

    if (failed.length > 0) return { imported: 0, failed };

    const fieldDeltas = new Map<Id<"participantFields">, FieldAnswerDelta>();

    for (const { reg, fieldValues } of candidates) {
      await ctx.patchReadRegistration(reg, {
        fieldValues,
        searchText: personSearchText(
          reg.attendeeName,
          reg.attendeeEmail,
          fieldValuesSearchText(fieldValues),
        ),
        updatedAt: Date.now(),
      });
      mergeFieldAnswerDeltas(
        fieldDeltas,
        answerCountDeltasFromChange(ctx, reg.fieldValues, fieldValues),
      );
    }

    await applyFieldAnswerCountDeltas(ctx, fieldDeltas);

    return { imported: candidates.length, failed };
  },
});

type CreatedRegistrationRow = {
  rowNumber: number;
  registrationId: Id<"registrations">;
  ticketId: Id<"tickets">;
};

type UpdatedRegistrationRow = {
  rowNumber: number;
  registrationId: Id<"registrations">;
  ticketId: Id<"tickets"> | null;
};

/** Imports up to 50 Participant rows into an Event, updating unique email matches or creating new Registrations and Tickets within Capacity, and optionally queueing confirmation emails. */
export const importBatch = bulkMemberMutation({
  permission: "participants:manage",
  audit: { action: "Imported registrations", table: "registrations" },
  args: {
    eventId: v.id("events"),
    rows: v.array(
      v.object({
        rowNumber: v.number(),
        attendeeName: v.string(),
        attendeeEmail: v.string(),
        answers: participantAnswers,
      }),
    ),
    sendConfirmationEmails: v.boolean(),
  },
  handler: async (ctx, { eventId, rows, sendConfirmationEmails }) => {
    if (rows.length > IMPORT_BATCH_LIMIT) {
      throw new ConvexError(`Cannot import more than ${IMPORT_BATCH_LIMIT} registrations at once`);
    }

    const event = await requireEventWithMembership(ctx, eventId);
    const allFields = await listParticipantFields(ctx, eventId);
    const fields = allFields.filter(isActiveParticipantField);
    const activeFieldIds = new Set<string>(fields.map((field) => field._id));

    const archivedFieldIds = new Set<string>(
      allFields.filter((field) => !isActiveParticipantField(field)).map((field) => field._id),
    );

    const enforceUniqueEmails = !event.allowMultipleRegistrationsPerEmail;
    const importedEmails = new Set<string>();
    const failed: { rowNumber: number; email: string; reason: string }[] = [];
    const fieldDeltas = new Map<Id<"participantFields">, FieldAnswerDelta>();
    const country = orgCountry(ctx.org);

    const successfulCandidates: {
      rowNumber: number;
      name: string;
      email: string;
      fieldValues: FieldValues;
      reg?: Doc<"registrations">;
    }[] = [];

    const countedEvent = event.capacity > 0 ? await reclaimLapsedHolds(ctx, event._id) : event;

    const counted = countedEvent ? await withRegistrationCounts(ctx, countedEvent) : null;
    let seatsLeft = counted ? (spotsRemaining(counted) ?? Number.POSITIVE_INFINITY) : 0;

    for (const row of rows) {
      const rejectRow = (reason: string) => {
        failed.push({
          rowNumber: row.rowNumber,
          email: row.attendeeEmail.trim().toLowerCase(),
          reason,
        });
      };

      const parsedPerson = personSchema.safeParse({
        name: row.attendeeName,
        email: row.attendeeEmail,
      });

      if (!parsedPerson.success) {
        rejectRow(firstZodIssueMessage(parsedPerson.error, "Could not import participant"));
        continue;
      }

      const person = parsedPerson.data;

      if (importedEmails.has(person.email)) {
        rejectRow("Duplicate email in CSV");
        continue;
      }

      const matches = await ctx.db
        .query("registrations")
        .withIndex("by_event_and_email", (q) =>
          q.eq("eventId", eventId).eq("attendeeEmail", person.email),
        )
        .take(2);

      if (matches.length > 1) {
        rejectRow("Multiple registrations use this email; import by registration ID");
        continue;
      }

      const reg = matches[0];
      const rowFieldIdErrors: string[] = [];

      for (const fieldId of Object.keys(row.answers)) {
        if (activeFieldIds.has(fieldId)) continue;

        rowFieldIdErrors.push(
          archivedFieldIds.has(fieldId)
            ? `Cannot import an answer for an archived field: ${fieldId}`
            : fieldNotFoundMessage(fieldId),
        );
      }

      const rowFields = reg
        ? fields.filter((field) => Object.hasOwn(row.answers, field._id))
        : fields;

      const fieldValues = importRowFieldValues(
        rowFields,
        row.answers,
        reg?.fieldValues ?? {},
        country,
        rowFieldIdErrors,
      );

      if (Result.isFailure(fieldValues)) {
        rejectRow(participantAnswersRejectionReason(fieldValues.failure));
        continue;
      }

      if (!reg && seatsLeft <= 0) {
        rejectRow("Event is full");
        continue;
      }

      successfulCandidates.push({
        rowNumber: row.rowNumber,
        name: person.name,
        email: person.email,
        fieldValues: fieldValues.success,
        reg,
      });

      if (!reg) seatsLeft -= 1;

      if (enforceUniqueEmails || reg) importedEmails.add(person.email);
    }

    const emailDelays = sendConfirmationEmails
      ? await reserveImportEmailDelays(
          ctx,
          successfulCandidates.filter((candidate) => !candidate.reg).length,
        )
      : [];

    const created: CreatedRegistrationRow[] = [];
    const updated: UpdatedRegistrationRow[] = [];
    let leftWaitlist = 0;

    for (const candidate of successfulCandidates) {
      if (candidate.reg) {
        await ctx.db.patch("registrations", candidate.reg._id, {
          attendeeName: candidate.name,
          ...personIndexFields(
            candidate.name,
            candidate.reg.attendeeEmail,
            fieldValuesSearchText(candidate.fieldValues),
          ),
          fieldValues: candidate.fieldValues,
          updatedAt: Date.now(),
        });
        const ticket = await ticketForRegistration(ctx, candidate.reg._id);

        updated.push({
          rowNumber: candidate.rowNumber,
          registrationId: candidate.reg._id,
          ticketId: ticket?._id ?? null,
        });

        continue;
      }

      const { registrationId, ticketId, leftWaitlistCount } = await insertRegistrationWithTicket(
        ctx,
        {
          event,
          name: candidate.name,
          email: candidate.email,
          fieldValues: candidate.fieldValues,
          confirmationEmailDelayMs: emailDelays[created.length] ?? null,
        },
      );

      leftWaitlist += leftWaitlistCount;
      created.push({ rowNumber: candidate.rowNumber, registrationId, ticketId });
    }

    for (const candidate of successfulCandidates) {
      mergeFieldAnswerDeltas(
        fieldDeltas,
        answerCountDeltasFromChange(ctx, candidate.reg?.fieldValues ?? {}, candidate.fieldValues),
      );
    }

    const imported = successfulCandidates.length;

    if (imported > 0) {
      const latestEvent = countedEvent ?? event;
      const wasFull = await readIsEventFull(ctx, latestEvent);

      await addRegistrationCounts(ctx, latestEvent._id, {
        registeredCount: created.length,
        waitlistCount: -leftWaitlist,
      });
      await applyFieldAnswerCountDeltas(ctx, fieldDeltas);

      await scheduleEventNotification(ctx, {
        orgId: event.orgId,
        kind: "registration.imported",
        event: latestEvent,
        count: imported,
        url: eventDashboardUrl(event._id, "participants"),
      });

      await notifyCapacityChange(ctx, latestEvent, wasFull);
    }

    return {
      imported,
      failed,
      created,
      updated,
      emailsQueued: sendConfirmationEmails ? created.length : 0,
    };
  },
});

/** Deletes a Registration and its Ticket, updates Event and daily registration counts, and schedules deletion and Capacity-change notifications. */
export const remove = memberMutation({
  permission: "participants:manage",
  audit: { action: "Removed registration", table: "registrations" },
  args: { registrationId: v.id("registrations") },
  handler: async (ctx, { registrationId }) => {
    const { reg, event } = await requireOrganiserForRegistration(ctx, registrationId);
    const wasFull = await readIsEventFull(ctx, event);

    await countCheckIns(ctx, event._id, await deleteRegistration(ctx, reg));
    await applyFieldAnswerCountDeltas(ctx, answerCountDeltasFromValues(ctx, reg.fieldValues, -1));
    await countRegistrationDays(ctx, event.orgId, [reg], -1);

    await addRegistrationCounts(ctx, event._id, removedRegistrationCounts([reg]));

    await scheduleEventNotification(ctx, {
      orgId: event.orgId,
      kind: "registration.deleted",
      event,
      person: reg.attendeeName,
      url: eventDashboardUrl(event._id, "participants"),
    });

    await notifyCapacityChange(ctx, event, wasFull);
  },
});

const BULK_MUTATION_LIMIT = 100;

/** Deletes up to 100 Registrations from the same Event and their Tickets, updates Event and daily registration counts, and schedules deletion and Capacity-change notifications. */
export const removeMany = bulkMemberMutation({
  permission: "participants:manage",
  audit: { action: "Removed registrations", table: "registrations" },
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

    const [firstRegistration] = registrations;

    if (!firstRegistration) return;

    const event = await requireEventWithMembership(ctx, firstRegistration.eventId);
    const wasFull = await readIsEventFull(ctx, event);
    const removedCheckIns: TicketCheckInCountChange[] = [];
    const fieldDeltas = new Map<Id<"participantFields">, FieldAnswerDelta>();

    for (const reg of registrations) {
      if (reg.eventId !== event._id) {
        throw new ConvexError("Registrations must belong to the same event");
      }

      removedCheckIns.push(...(await deleteRegistration(ctx, reg)));
      mergeFieldAnswerDeltas(fieldDeltas, answerCountDeltasFromValues(ctx, reg.fieldValues, -1));
    }

    await applyFieldAnswerCountDeltas(ctx, fieldDeltas);

    await countCheckIns(ctx, event._id, removedCheckIns);

    await countRegistrationDays(ctx, event.orgId, registrations, -1);

    await addRegistrationCounts(ctx, event._id, removedRegistrationCounts(registrations));

    await scheduleEventNotification(ctx, {
      orgId: event.orgId,
      kind: "registration.deleted",
      event,
      person: registrations.length === 1 ? firstRegistration.attendeeName : undefined,
      count: registrations.length,
      url: eventDashboardUrl(event._id, "participants"),
    });

    await notifyCapacityChange(ctx, event, wasFull);
  },
});

/**
 * Updates a Registration's Participant details, Participant Field answers, and Check-in states (`sessionCheckIns` takes precedence over `checkedIn`), keeping whatever the caller leaves out. Saves nothing and returns `changedMeanwhile` with the stored values if someone else has changed a value in `replacing`.
 *
 * @throws {ConvexError} When an answer or email is rejected, a Check-in session is missing or being deleted, or a Check-in change is refused for a void or suspended Ticket; the whole edit rolls back.
 */
export const update = zMemberMutation({
  permission: "participants:manage",
  audit: { action: "Edited registration", table: ["registrations", "tickets"] },
  args: updateRegistrationArgs,
  handler: async (ctx, args) => {
    const { reg, event } = await requireOrganiserForRegistration(ctx, args.registrationId);

    const name = args.attendeeName ?? reg.attendeeName;
    const email = args.attendeeEmail ?? reg.attendeeEmail;

    if (email !== reg.attendeeEmail) {
      const available = await checkEmailAvailableForEvent(ctx, event, email, reg._id);

      if (Result.isFailure(available)) throw registrationRejection(available.failure);
    }

    const fields = await listParticipantFields(ctx, event._id);
    const fieldValues = { ...reg.fieldValues };
    const country = orgCountry(ctx.org);

    const fieldsById = new Map<string, (typeof fields)[number]>(
      fields.map((field) => [field._id, field]),
    );

    for (const [fieldId, raw] of Object.entries(args.answers ?? {})) {
      const field = fieldsById.get(fieldId);

      if (!field) throw new ConvexError("Field not found");

      const isArchived = !isActiveParticipantField(field);

      if (isArchived && !answerHasValue(reg.fieldValues[field._id]?.value)) {
        if (answerHasValue(raw)) {
          throw new ConvexError("Cannot add an answer to an archived field");
        }

        continue;
      }

      const value = validatedAnswerFieldValue(field, raw, {
        archived: isArchived,
        keptValue: reg.fieldValues[field._id],
        country,
      });

      if (Result.isFailure(value)) throw registrationRejection(value.failure);

      fieldValues[field._id] = value.success;
    }

    const changedMeanwhile = detailsChangedSinceShown(
      reg,
      { attendeeName: name, attendeeEmail: email, fieldValues },
      args.replacing ?? {},
    );

    if (changedMeanwhile) return { kind: "changedMeanwhile", stored: changedMeanwhile } as const;

    const withinTotal = checkFieldValuesWithinTotal(fieldValues);

    if (Result.isFailure(withinTotal)) throw registrationRejection(withinTotal.failure);

    const ticket = await ticketForRegistration(ctx, reg._id);

    if (!ticket) throw new ConvexError("Ticket not found");

    const now = Date.now();
    await ctx.db.patch("registrations", reg._id, {
      attendeeName: name,
      attendeeEmail: email,
      ...personIndexFields(name, email, fieldValuesSearchText(fieldValues)),
      fieldValues,
      updatedAt: now,
    });

    if (email !== reg.attendeeEmail && reg.capacityReleasedAt === undefined) {
      await addRegistrationCounts(ctx, event._id, {
        waitlistCount: -(await deleteWaitlistEntryFor(ctx, event._id, email)),
      });
    }

    await syncFieldAnswerCountsOnUpdate(ctx, reg.fieldValues, fieldValues);

    if (args.sessionCheckIns !== undefined) {
      for (const sessionId of Object.keys(args.sessionCheckIns)) {
        const session = findCheckInSession(event.checkInSessions, sessionId);

        if (!session) throw new ConvexError("Check-in session not found");

        if (isCheckInSessionDeleting(session)) {
          throw new ConvexError("This check-in session is being deleted");
        }
      }

      for (const session of event.checkInSessions) {
        if (!Object.hasOwn(args.sessionCheckIns, session.id)) continue;

        const desired = args.sessionCheckIns[session.id];
        const freshTicket = await ctx.db.get("tickets", ticket._id);
        const freshEvent = await ctx.db.get("events", event._id);

        if (!freshTicket || !freshEvent) break;

        const alreadyCheckedIn = isTicketCheckedInForSession(freshTicket.checkIns, session.id);

        if (desired !== alreadyCheckedIn) {
          const changed: Result.Result<unknown, TicketCheckInError> = desired
            ? await checkInTicket(ctx, freshTicket, freshEvent, ctx.membership._id, {
                sessionId: session.id,
                now,
              })
            : await undoTicketCheckIn(ctx, freshTicket, freshEvent, {
                sessionId: session.id,
                now,
              });

          if (Result.isFailure(changed)) {
            throw new ConvexError(ticketCheckInRefusalMessage(changed.failure));
          }
        }
      }
    } else if (args.checkedIn !== undefined) {
      const targetSessionId = event.activeCheckInSessionId;
      const alreadyCheckedIn = isTicketCheckedInForSession(ticket.checkIns, targetSessionId);

      if (args.checkedIn !== alreadyCheckedIn) {
        const changed: Result.Result<unknown, TicketCheckInError> = args.checkedIn
          ? await checkInTicket(ctx, ticket, event, ctx.membership._id, {
              sessionId: targetSessionId,
              now,
            })
          : await undoTicketCheckIn(ctx, ticket, event, { sessionId: targetSessionId, now });

        if (Result.isFailure(changed)) {
          throw new ConvexError(ticketCheckInRefusalMessage(changed.failure));
        }
      }
    }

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

    return { kind: "saved" } as const;
  },
});

/** Internal query that resolves an Organisation-scoped Registration's Event, Participant email and name, and Ticket access token for confirmation resending. */
export const resendTarget = internalQuery({
  args: { orgId: v.id("organizations"), registrationId: v.id("registrations") },
  handler: async (ctx, { orgId, registrationId }) => {
    const reg = await ctx.db.get("registrations", registrationId);

    if (!reg) throw new ConvexError("Registration not found");
    const event = await ctx.db.get("events", reg.eventId);

    if (!event) throw new ConvexError("Event not found");
    assertOrgOwnership({ org: { _id: orgId } }, event.orgId);

    const ticket = await ticketForRegistration(ctx, reg._id);

    if (!ticket) throw new ConvexError("Ticket not found");

    return {
      eventId: reg.eventId,
      email: reg.attendeeEmail,
      attendeeName: reg.attendeeName,
      accessToken: ticket.accessToken,
    };
  },
});

/**
 * Admin action that reserves a rate-limited resend slot, emails a Participant's Ticket confirmation link again, and records an audit entry.
 *
 * @throws {ConvexError} When the Registration is not in the Organisation, the resend is refused by its cooldown or 24-hour cap, or the email could not be handed off.
 */
export const resendConfirmation = memberAction({
  permission: "participants:manage",
  args: { registrationId: v.id("registrations") },
  handler: async (ctx, { registrationId }): Promise<ConfirmationSendResult> =>
    await runConvexAction(
      Effect.promise(
        async (): Promise<ConfirmationResendTarget & { attendeeName: string }> =>
          await ctx.runQuery(internal.registrations.resendTarget, {
            orgId: ctx.org._id,
            registrationId,
          }),
      ).pipe(
        Effect.flatMap((target) =>
          sendConfirmationResend(ctx, target, {
            actor: auditActor(ctx),
            eventId: target.eventId,
            registrationId,
            attendeeName: target.attendeeName,
          }),
        ),
        Effect.catch(answerConfirmationResendFailure),
      ),
      casesHandled,
    ),
});

/** Internal mutation that verifies a public resend request's Verification code, looks up the Event Registration by email, consumes the code, and reserves a rate-limited confirmation resend; a replay of the same code returns the first reservation. */
export const reserveVerifiedTicketResend = internalMutation({
  args: {
    eventSlug: v.string(),
    email: v.string(),
    verificationCode: v.string(),
    verificationRequest: v.string(),
  },
  handler: async (ctx, args) => {
    const { event } = await requirePublicEventBySlug(ctx, args.eventSlug);
    const email = parseOrThrow(personEmailSchema, args.email);

    const check = await checkVerificationCodeFor(
      ctx,
      {
        eventId: event._id,
        email,
        code: parseOrThrow(verificationCodeSchema, args.verificationCode),
        request: args.verificationRequest,
      },
      "ticket-resend",
    );

    if (check.kind === "code-rejected") return check;

    const reg =
      check.kind === "replayed"
        ? await ctx.db.get("registrations", check.outcome.registrationId)
        : await ctx.db
            .query("registrations")
            .withIndex("by_event_and_email", (q) =>
              q.eq("eventId", event._id).eq("attendeeEmail", email),
            )
            .first();

    const ticket = reg ? await ticketForRegistration(ctx, reg._id) : null;

    if (!reg || !ticket) throw new ConvexError("Registration not found");

    if (check.kind === "replayed") {
      if (reg.attendeeEmail !== email) return usedVerificationCodeRejected();

      return {
        kind: "reserved" as const,
        accessToken: ticket.accessToken,
        resend: check.outcome.resend,
      };
    }

    const resend = await reserveConfirmationResend(ctx, event._id, email, Date.now());

    if (Result.isFailure(resend)) {
      throw new ConvexError(confirmationResendFailureMessage(resend.failure));
    }

    await consumeVerificationCode(ctx, check.verificationCodeId, {
      flow: "ticket-resend",
      registrationId: reg._id,
      resend: resend.success,
    });

    return { kind: "reserved" as const, accessToken: ticket.accessToken, resend: resend.success };
  },
});

/** Failure returned when a reserved Ticket resend could not be emailed; `message` is shown to the Participant. `sendConfirmation` has already logged a failed send. */
class VerifiedTicketResendError extends Data.TaggedError("VerifiedTicketResendError")<{
  readonly operation: "sendVerifiedTicketResend";
  readonly reason: "Suppressed" | "TicketMissing" | "NotConfigured" | "Rejected" | "Unavailable";
  readonly message: string;
}> {}

function verifiedTicketResendFailed(
  reason: VerifiedTicketResendError["reason"],
  message: string,
): Effect.Effect<never, VerifiedTicketResendError> {
  return Effect.fail(
    new VerifiedTicketResendError({ operation: "sendVerifiedTicketResend", reason, message }),
  );
}

const sendVerifiedTicketResend = Effect.fn("sendVerifiedTicketResend")(function* (
  ctx: ActionCtx,
  args: FunctionArgs<typeof internal.registrations.reserveVerifiedTicketResend>,
): Effect.fn.Return<VerificationCodeRejected | { kind: "sent" }, VerifiedTicketResendError> {
  const reserved = yield* Effect.promise(() =>
    retryWriteConflicts(() =>
      ctx.runMutation(internal.registrations.reserveVerifiedTicketResend, args),
    ),
  );

  if (reserved.kind === "code-rejected") return reserved;

  const sent = yield* Effect.promise(() =>
    ctx.runAction(internal.communications.emails.sendConfirmation, {
      accessToken: reserved.accessToken,
      resend: reserved.resend,
    }),
  );

  switch (sent.kind) {
    case "sent":
      return { kind: "sent" };
    case "suppressed":
      return yield* verifiedTicketResendFailed("Suppressed", emailSuppressionMessage(sent.reason));
    case "missing":
      return yield* verifiedTicketResendFailed("TicketMissing", "Registration not found");
    case "not-configured":
      return yield* verifiedTicketResendFailed(
        "NotConfigured",
        confirmationFailureMessage(sent.kind),
      );
    case "rejected":
      return yield* verifiedTicketResendFailed("Rejected", confirmationFailureMessage(sent.kind));
    case "unavailable":
      return yield* verifiedTicketResendFailed(
        "Unavailable",
        confirmationFailureMessage(sent.kind),
      );
    default:
      return casesHandled(sent, "Unknown confirmation email outcome");
  }
});

/** Public verified action that consumes a Verification code, reserves a rate-limited Ticket resend, and sends the confirmation email, failing if the address is a Suppressed address or delivery is rejected. */
export const resendTicketWithCode = verifiedSubmissionAction({
  args: {
    eventSlug: v.string(),
    email: v.string(),
    verificationCode: v.string(),
    verificationRequest: v.string(),
  },
  emailArg: "email",
  handler: async (ctx, args): Promise<VerificationCodeRejected | { kind: "sent" }> =>
    await runConvexAction(
      sendVerifiedTicketResend(ctx, args).pipe(
        Effect.catch((cause) => Effect.succeed(new ConvexError(cause.message))),
      ),
      casesHandled,
    ),
});

async function requireOrganiserForRegistration(
  ctx: (QueryCtx | MutationCtx) & Pick<MemberContext, "org" | "can">,
  registrationId: Id<"registrations">,
) {
  const reg = await ctx.db.get("registrations", registrationId);

  if (!reg) throw new ConvexError("Registration not found");
  const event = await requireEventWithMembership(ctx, reg.eventId);

  return { reg, event };
}

async function registrationPayment(ctx: QueryCtx, registrationId: Id<"registrations">) {
  const checkout = await ctx.db
    .query("checkoutSessions")
    .withIndex("by_completed_registration", (q) => q.eq("detail.registrationId", registrationId))
    .unique();

  if (!checkout) return { amountKeptCents: null, discountCode: null };

  return { amountKeptCents: keptCents(checkout), discountCode: checkout.discount?.code ?? null };
}

function registrationBadgeRow(reg: Doc<"registrations">) {
  return {
    _id: reg._id,
    attendeeName: reg.attendeeName,
    attendeeEmail: reg.attendeeEmail,
    fieldValues: reg.fieldValues,
  };
}

async function registrationExportRow(ctx: QueryCtx, reg: Doc<"registrations">) {
  const [ticket, payment] = await Promise.all([
    ticketForRegistration(ctx, reg._id),
    registrationPayment(ctx, reg._id),
  ]);

  return {
    ...registrationBadgeRow(reg),
    _creationTime: reg._creationTime,
    checkedIn: ticket?.hasCheckIn ?? false,
    checkedInSessionIds: ticket ? Object.keys(ticket.checkIns) : [],
    ...payment,
  };
}

function filteredTicketStream(
  ctx: QueryCtx,
  eventId: Id<"events">,
  order: "asc" | "desc",
  checkIn: CheckInFilter | undefined,
  requiresCheckedIn: boolean,
) {
  const index = ticketFilterIndex(checkIn, requiresCheckedIn);
  const tickets = stream(ctx.db, schema).query("tickets");

  switch (index) {
    case "has_true":
    case "has_false":
      return tickets
        .withIndex("by_event_and_has_check_in", (q) =>
          q.eq("eventId", eventId).eq("hasCheckIn", index === "has_true"),
        )
        .order(order);

    case "all":
      return tickets.withIndex("by_event", (q) => q.eq("eventId", eventId)).order(order);

    default:
      return casesHandled(index);
  }
}

function registrationsSortedBy(ctx: QueryCtx, eventId: Id<"events">, sort: ParticipantSort) {
  const registrations = paginator(ctx.db, schema).query("registrations");

  switch (sort) {
    case "name":
      return registrations.withIndex("by_event_and_name_sort_key", (q) => q.eq("eventId", eventId));
    case "email":
      return registrations.withIndex("by_event_and_email", (q) => q.eq("eventId", eventId));
    case "registered":
      return registrations.withIndex("by_event", (q) => q.eq("eventId", eventId));
    default:
      return casesHandled(sort);
  }
}

async function registrationsForTickets(ctx: QueryCtx, tickets: Doc<"tickets">[]) {
  const rows = await Promise.all(
    tickets.map(async (ticket) => {
      const registration = await ctx.db.get("registrations", ticket.registrationId);

      return registration ? { ...registration, ticket } : null;
    }),
  );

  return rows.filter((row) => row !== null);
}

/** Delete a Registration and its Ticket, returning the Check-in count change the Ticket's Check-ins leave behind. The caller applies it and removes the Registration's answers from the Participant Field counts, so a bulk delete writes each count once. */
async function deleteRegistration(
  ctx: MutationCtx,
  reg: Pick<Doc<"registrations">, "_id">,
): Promise<TicketCheckInCountChange[]> {
  const ticket = await ticketForRegistration(ctx, reg._id);

  if (ticket) await ctx.db.delete("tickets", ticket._id);
  await ctx.db.delete("registrations", reg._id);

  if (!ticket || !hasAnyTicketCheckIn(ticket.checkIns)) return [];

  return [
    {
      ticketId: ticket._id,
      attendees: -1,
      sessions: Object.fromEntries(
        Object.keys(ticket.checkIns).map((sessionId) => [sessionId, -1]),
      ),
    },
  ];
}

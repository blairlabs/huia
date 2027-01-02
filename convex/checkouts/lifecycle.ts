import { v, ConvexError } from "convex/values";
import { readRegistrationCounts } from "@/convex/lib/registrationCounts";
import type { Infer } from "convex/values";
import * as Data from "effect/Data";
import * as Result from "effect/Result";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { env, internalMutation, internalQuery } from "@/convex/_generated/server";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { memberQuery, publicQuery } from "@/convex/lib/functions";
import { participantAnswers } from "@/convex/tables/events";
import {
  findDiscountCode,
  isDiscountCodeExhaustedById,
  reserveDiscountUseById,
  resolveDiscount,
} from "@/convex/discountCodes";
import {
  CHECKOUT_ATTEMPTS_READ_LIMIT,
  LIST_LIMIT,
  MIN_CHARGE_CENTS,
  SESSION_ATTACH_LEASE_MS,
  TICKET_HANDOFF_WINDOW_MS,
} from "@/shared/limits";
import { MAX_PENDING_CHECKOUTS_PER_EMAIL, reserveSeats } from "@/convex/lib/capacity";
import {
  applyCheckoutEvent,
  applyCheckoutEventById,
  scheduleHoldRelease,
} from "@/convex/checkouts/transitions";
import { deriveCheckoutState, discountUseToConsume } from "@/convex/checkouts/state";
import { holdSeat } from "@/convex/checkouts/seatHold";
import { countCompletedCheckout } from "@/convex/checkouts/revenue";
import { stripePaymentDashboardUrl } from "@/convex/checkouts/stripeDashboard";
import { requireEventWithMembership, requirePublicEventBySlug } from "@/convex/lib/events";
import { isOpenStatus } from "@/shared/event-status";
import { checkoutHoldsSeat, isCheckoutAttemptKey } from "@/shared/checkout-attempt";
import {
  findConflictingRegistration,
  confirmRegistration,
  registrationRejection,
  ticketForRegistration,
  validateAndBuildFieldValues,
} from "@/convex/lib/registrations";
import type { FieldValues } from "@/convex/lib/registrations";
import { personSchema } from "@/shared/person";
import { isSelectAnswer } from "@/shared/participant-answers";
import type { ParticipantAnswerInput } from "@/shared/participant-answers";
import { parseOrThrow } from "@/convex/lib/zodMutations";
import { personSearchText } from "@/convex/lib/tablePages";
import {
  checkVerificationCodeFor,
  consumeVerificationCode,
  spendVerificationAttempt,
  usedVerificationCodeRejected,
} from "@/convex/lib/verificationCodes";
import { DISCOUNT_CODE_REJECTED_MESSAGE } from "@/shared/discount-codes";
import { verificationCodeSchema } from "@/shared/verification-code";
import { orgCountry } from "@/shared/phone";
import { allowlistGate } from "@/convex/lib/allowlist";
import { logSweep, writeLog } from "@/convex/lib/log";
import { casesHandled } from "@/shared/defects";

/** Compares Checkout details with answers sorted by field ID, because Convex stores object keys sorted while a submission lists them in display order. */
function checkoutFingerprint(input: {
  name: string;
  email: string;
  fieldValues: FieldValues;
  discountCodeId?: Id<"discountCodes"> | null;
}): string {
  const answers = Object.entries(input.fieldValues)
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([fieldId, answer]) => {
      const value = answer?.value;

      return [fieldId, isSelectAnswer(value) ? value.optionId : value];
    });

  return JSON.stringify({
    name: input.name,
    email: input.email,
    answers,
    discountCodeId: input.discountCodeId ?? null,
  });
}

function fingerprintOfCheckout(checkout: Doc<"checkoutSessions">): string {
  return checkoutFingerprint({
    name: checkout.attendeeName,
    email: checkout.attendeeEmail,
    fieldValues: checkout.fieldValues,
    discountCodeId: checkout.discount?.codeId,
  });
}

/** Fingerprint of a submitted Checkout's details, or `null` when its Discount Code does not exist. */
async function submissionFingerprint(
  ctx: MutationCtx,
  draft: CheckoutDraft,
  discountCode: string | undefined,
): Promise<string | null> {
  const details = { name: draft.name, email: draft.email, fieldValues: draft.fieldValues };

  if (!discountCode?.trim()) return checkoutFingerprint(details);

  const codeDoc = await findDiscountCode(ctx, draft.event._id, discountCode);

  return codeDoc ? checkoutFingerprint({ ...details, discountCodeId: codeDoc._id }) : null;
}

/** Checks a Checkout submission's Verification code against its Event and email. */
async function checkSubmissionCode(
  ctx: MutationCtx,
  target: { eventId: Id<"events">; email: string },
  args: { verificationCode: string; verificationRequest: string },
) {
  return await checkVerificationCodeFor(
    ctx,
    {
      eventId: target.eventId,
      email: target.email,
      code: parseOrThrow(verificationCodeSchema, args.verificationCode),
      request: args.verificationRequest,
    },
    "checkout",
  );
}

/** A completed Checkout of an Event's submission key, however many attempts the key made. */
async function findCompletedForSubmission(
  ctx: QueryCtx,
  eventId: Id<"events">,
  submissionKey: string,
): Promise<Doc<"checkoutSessions"> | null> {
  return await ctx.db
    .query("checkoutSessions")
    .withIndex("by_event_and_submission_key_and_status", (q) =>
      q.eq("eventId", eventId).eq("submissionKey", submissionKey).eq("status", "completed"),
    )
    .first();
}

/** What a completed Checkout bought, with no `accessToken` once its Ticket is deleted, or `null` when the Checkout is not completed. */
async function completedCheckoutTicket(
  ctx: MutationCtx,
  checkout: Doc<"checkoutSessions">,
): Promise<{ accessToken: string | undefined } | null> {
  if (checkout.detail.kind !== "completed") return null;

  return {
    accessToken: (await ticketForRegistration(ctx, checkout.detail.registrationId))?.accessToken,
  };
}

/** What a submission already bought: the earlier payment its Verification code found paid, else its own key's completed Checkout. One key never pays twice. */
async function alreadyBought(
  ctx: MutationCtx,
  eventId: Id<"events">,
  submissionKey: string,
  paidCheckoutId: Id<"checkoutSessions"> | undefined,
): Promise<{ accessToken: string | undefined } | null> {
  if (paidCheckoutId) {
    const paid = await ctx.db.get("checkoutSessions", paidCheckoutId);

    return (paid && (await completedCheckoutTicket(ctx, paid))) ?? { accessToken: undefined };
  }

  const completed = await findCompletedForSubmission(ctx, eventId, submissionKey);

  return completed ? await completedCheckoutTicket(ctx, completed) : null;
}

const CHECKOUT_TTL_MS = 35 * 60 * 1000;

const ASYNC_PAYMENT_HOLD_MS = 7 * 24 * 60 * 60 * 1000;

const STRIPE_SESSION_TTL_MS = 32 * 60 * 1000;
const STRIPE_MIN_SESSION_TTL_MS = 30 * 60 * 1000;
const STRIPE_EXPIRY_MARGIN_MS = 30 * 1000;

// fallow-ignore-next-line complexity -- each early return rejects one way a saved Checkout can no longer be reused.
function isReusableCheckout(
  checkout: Doc<"checkoutSessions">,
  eventId: Id<"events">,
  amountCents: number,
  fingerprint: string,
  now: number,
): boolean {
  const state = deriveCheckoutState(checkout, now);

  if (state.kind !== "pending" || checkout.eventId !== eventId) return false;

  if (state.lapsed || checkout.amountCents !== amountCents) return false;

  const stripeRemainingMs = checkout.stripeExpiresAt * 1000 - now;

  const minRemainingMs =
    state.stripeSession.kind === "attached"
      ? STRIPE_EXPIRY_MARGIN_MS
      : STRIPE_MIN_SESSION_TTL_MS + STRIPE_EXPIRY_MARGIN_MS;

  if (stripeRemainingMs < minRemainingMs) return false;

  return fingerprintOfCheckout(checkout) === fingerprint;
}

const SWEEP_BATCH = 100;

type CheckoutDraft = {
  event: Doc<"events">;
  name: string;
  email: string;
  fieldValues: FieldValues;
  submissionKey: string;
  attempts: Doc<"checkoutSessions">[];
};

type CheckoutPrice = {
  amountCents: number;
  discount: Doc<"checkoutSessions">["discount"];
  resolvedCode: Doc<"discountCodes"> | undefined;
};

type CheckoutAttempts = {
  pendingForSubmission: Doc<"checkoutSessions">[];
  competing: Doc<"checkoutSessions">[];
};

/** Reason a Checkout submission is refused before anything is written. */
export type CheckoutRefusalReason =
  | "RegistrationClosed"
  | "PaymentNotRequired"
  | "CheckoutInProgress"
  | "TooManyCheckouts"
  | "TicketUnavailable"
  | "StripeNotConfigured";

/** Failure returned when a Checkout submission is refused before anything is written. */
class CheckoutRefusedError extends Data.TaggedError("CheckoutRefusedError")<{
  readonly operation: "prepare";
  readonly reason: CheckoutRefusalReason;
  readonly message: string;
}> {}

function checkoutRefused(
  reason: CheckoutRefusalReason,
): Result.Result<never, CheckoutRefusedError> {
  return Result.fail(
    new CheckoutRefusedError({
      operation: "prepare",
      reason,
      message: `Checkout preparation refused with reason ${reason}`,
    }),
  );
}

function refusedCheckout(error: CheckoutRefusedError) {
  return { kind: "checkout-refused" as const, reason: error.reason };
}

async function loadCheckoutDraft(
  ctx: MutationCtx,
  args: {
    eventSlug: string;
    attendeeName: string;
    attendeeEmail: string;
    answers: Record<string, ParticipantAnswerInput>;
  },
  submissionKey: string,
): Promise<Result.Result<CheckoutDraft, CheckoutRefusedError>> {
  const { event, org } = await requirePublicEventBySlug(ctx, args.eventSlug);

  if (!isOpenStatus(event.status)) return checkoutRefused("RegistrationClosed");

  if (event.ticketPriceCents <= 0) return checkoutRefused("PaymentNotRequired");

  const { name, email } = parseOrThrow(personSchema, {
    name: args.attendeeName,
    email: args.attendeeEmail,
  });

  const attempts = await loadAttemptsForSubmission(ctx, event._id, submissionKey);

  const fieldValues = await validateAndBuildFieldValues(
    ctx,
    event,
    args.answers,
    orgCountry(org),
    attempts[0]?.fieldValues ?? {},
  );

  if (Result.isFailure(fieldValues)) throw registrationRejection(fieldValues.failure);

  return Result.succeed({
    event,
    name,
    email,
    fieldValues: fieldValues.success,
    submissionKey,
    attempts,
  });
}

async function loadAttemptsForSubmission(
  ctx: MutationCtx,
  eventId: Id<"events">,
  submissionKey: string,
): Promise<Doc<"checkoutSessions">[]> {
  return (
    await ctx.db
      .query("checkoutSessions")
      .withIndex("by_submission_key", (q) => q.eq("submissionKey", submissionKey))
      .order("desc")
      .take(CHECKOUT_ATTEMPTS_READ_LIMIT)
  ).filter((c) => c.eventId === eventId);
}

async function loadLiveAttemptsForEmail(
  ctx: MutationCtx,
  eventId: Id<"events">,
  email: string,
  submissionKey: string,
  now: number,
): Promise<Doc<"checkoutSessions">[]> {
  return (
    await ctx.db
      .query("checkoutSessions")
      .withIndex("by_event_and_email", (q) => q.eq("eventId", eventId).eq("attendeeEmail", email))
      .order("desc")
      .take(CHECKOUT_ATTEMPTS_READ_LIMIT)
  ).filter((checkout) => {
    const state = deriveCheckoutState(checkout, now);

    return state.kind === "pending" && !state.lapsed && checkout.submissionKey !== submissionKey;
  });
}

function isAttachingCheckout(competing: Doc<"checkoutSessions">[], now: number): boolean {
  return competing.some((checkout) => {
    const state = deriveCheckoutState(checkout, now);

    return state.kind === "pending" && state.stripeSession.kind === "attaching";
  });
}

/** Stripe sessions of Checkouts about to be replaced that have not been confirmed closed, so they could still take a payment. */
function openReplacedSessions(
  replaced: Doc<"checkoutSessions">[],
  closedSessionIds: readonly string[],
) {
  return replaced.flatMap(({ stripeSessionId }) =>
    stripeSessionId && !closedSessionIds.includes(stripeSessionId) ? [stripeSessionId] : [],
  );
}

async function loadAllowedAttempts(
  ctx: MutationCtx,
  draft: CheckoutDraft,
  forSubmission: Doc<"checkoutSessions">[],
  now: number,
): Promise<Result.Result<CheckoutAttempts, CheckoutRefusedError>> {
  const pendingForSubmission = forSubmission.filter(
    (checkout) => deriveCheckoutState(checkout, now).kind === "pending",
  );

  const pendingForEmail = await loadLiveAttemptsForEmail(
    ctx,
    draft.event._id,
    draft.email,
    draft.submissionKey,
    now,
  );

  const competing = draft.event.allowMultipleRegistrationsPerEmail ? [] : pendingForEmail;

  if (isAttachingCheckout(competing, now)) return checkoutRefused("CheckoutInProgress");

  if (
    draft.event.allowMultipleRegistrationsPerEmail &&
    pendingForEmail.length >= MAX_PENDING_CHECKOUTS_PER_EMAIL
  ) {
    return checkoutRefused("TooManyCheckouts");
  }

  return Result.succeed({ pendingForSubmission, competing });
}

function supersededAttempts(attempts: CheckoutAttempts): Doc<"checkoutSessions">[] {
  return [...attempts.pendingForSubmission, ...attempts.competing];
}

function discountHoldsToRelease(attempts: CheckoutAttempts, now: number): Id<"discountCodes">[] {
  return supersededAttempts(attempts).flatMap((checkout) => {
    const state = deriveCheckoutState(checkout, now);

    return state.kind === "pending" && state.discountReserved && state.discountCodeId !== null
      ? [state.discountCodeId]
      : [];
  });
}

function seatHoldCount(attempts: CheckoutAttempts): number {
  return supersededAttempts(attempts).filter((checkout) => checkoutHoldsSeat(checkout)).length;
}

function clampToMinimumCharge(amountCents: number): number {
  return amountCents > 0 && amountCents < MIN_CHARGE_CENTS ? 0 : amountCents;
}

async function resolveCheckoutPrice(
  ctx: MutationCtx,
  event: Doc<"events">,
  discountCode: string | undefined,
  releasableHolds: readonly Id<"discountCodes">[],
): Promise<CheckoutPrice | null> {
  if (!discountCode?.trim()) {
    return {
      amountCents: clampToMinimumCharge(event.ticketPriceCents),
      discount: undefined,
      resolvedCode: undefined,
    };
  }

  const resolved = await resolveDiscount(ctx, event, discountCode, releasableHolds);

  if (!resolved) return null;

  const amountCents = clampToMinimumCharge(resolved.finalAmountCents);

  return {
    amountCents,
    discount: {
      codeId: resolved.codeDoc._id,
      code: resolved.codeDoc.code,
      amountCents: event.ticketPriceCents - amountCents,
    },
    resolvedCode: resolved.codeDoc,
  };
}

/**
 * Reserves the resolved Discount Code use after earlier writes in the same transaction. An
 * exhausted code throws to roll those writes back, because `resolveDiscount` already accepted it.
 */
async function reserveResolvedDiscount(
  ctx: MutationCtx,
  codeDoc: Doc<"discountCodes">,
): Promise<void> {
  if ((await reserveDiscountUseById(ctx, codeDoc._id)).kind === "exhausted") {
    throw new ConvexError(DISCOUNT_CODE_REJECTED_MESSAGE);
  }
}

function findReusableCheckout(
  pendingForSubmission: Doc<"checkoutSessions">[],
  eventId: Id<"events">,
  amountCents: number,
  fingerprint: string,
  now: number,
): Doc<"checkoutSessions"> | undefined {
  if (amountCents === 0) return undefined;

  return pendingForSubmission.find((c) =>
    isReusableCheckout(c, eventId, amountCents, fingerprint, now),
  );
}

/** Expires replaced Checkouts whose Stripe sessions are already confirmed closed, so none needs closing again. */
async function expireSupersededAttempts(
  ctx: MutationCtx,
  attempts: Doc<"checkoutSessions">[],
  now: number,
): Promise<void> {
  for (const superseded of attempts) {
    await applyCheckoutEventById(ctx, superseded._id, { type: "checkout-expired", now });
  }
}

async function hasSeatForAttempt(
  ctx: MutationCtx,
  event: Doc<"events">,
  attempts: CheckoutAttempts,
): Promise<boolean> {
  return (await reserveSeats(ctx, event, 1, { releasedHolds: seatHoldCount(attempts) })) !== null;
}

/** Picks the Checkout a submission continues. A replayed Verification code only resumes its own open Checkout, never replacing another or opening a new one. */
async function chooseCheckoutAttempt(
  ctx: MutationCtx,
  draft: CheckoutDraft,
  price: CheckoutPrice,
  fingerprint: string,
  attempts: CheckoutAttempts,
  closedSessionIds: readonly string[],
  verificationCode: "unused" | "replayed",
  now: number,
): Promise<
  | { kind: "full" }
  | { kind: "checkouts-to-close"; stripeSessionIds: string[] }
  | { kind: "chosen"; reusable?: Doc<"checkoutSessions"> }
  | ReturnType<typeof usedVerificationCodeRejected>
> {
  const reusable = findReusableCheckout(
    attempts.pendingForSubmission,
    draft.event._id,
    price.amountCents,
    fingerprint,
    now,
  );

  const replaced = supersededAttempts(attempts).filter(({ _id }) => _id !== reusable?._id);

  if (verificationCode === "replayed" && (!reusable || replaced.length > 0))
    return usedVerificationCodeRejected();

  if (!reusable && !(await hasSeatForAttempt(ctx, draft.event, attempts))) {
    return { kind: "full" };
  }

  const stripeSessionIds = openReplacedSessions(replaced, closedSessionIds);

  if (stripeSessionIds.length > 0) return { kind: "checkouts-to-close", stripeSessionIds };

  await expireSupersededAttempts(ctx, replaced, now);

  return { kind: "chosen", reusable };
}

async function completeFreeCheckout(
  ctx: MutationCtx,
  draft: CheckoutDraft,
  price: CheckoutPrice,
  now: number,
): Promise<string> {
  const { accessToken, registrationId } = await confirmRegistration(ctx, {
    event: draft.event,
    name: draft.name,
    email: draft.email,
    fieldValues: draft.fieldValues,
  });

  if (price.resolvedCode) await reserveResolvedDiscount(ctx, price.resolvedCode);

  await ctx.db.insert("checkoutSessions", {
    eventId: draft.event._id,
    attendeeName: draft.name,
    attendeeEmail: draft.email,
    searchText: personSearchText(draft.name, draft.email),
    fieldValues: draft.fieldValues,
    discount: price.discount,
    amountCents: 0,
    status: "completed",
    detail: {
      kind: "completed",
      registrationId,
      completedAt: now,
      ticketHandoffOpen: false,
    },
    submissionKey: draft.submissionKey,
    stripeExpiresAt: Math.floor((now + STRIPE_SESSION_TTL_MS) / 1000),
    expiresAt: now + CHECKOUT_TTL_MS,
    updatedAt: now,
  });

  await countCompletedCheckout(ctx, { eventId: draft.event._id, amountCents: 0 });

  return accessToken;
}

function paidCheckoutResult(
  event: Doc<"events">,
  attendee: { name: string; email: string },
  refundPolicyUrl: string | null,
) {
  return {
    kind: "paid" as const,
    attendeeName: attendee.name,
    attendeeEmail: attendee.email,
    eventId: event._id,
    eventName: event.name,
    eventSlug: event.slug,
    refundPolicyUrl,
  };
}

function reusedPaidCheckout(
  reusable: Doc<"checkoutSessions">,
  event: Doc<"events">,
  refundPolicyUrl: string | null,
) {
  return {
    ...paidCheckoutResult(
      event,
      { name: reusable.attendeeName, email: reusable.attendeeEmail },
      refundPolicyUrl,
    ),
    checkoutId: reusable._id,
    amountCents: reusable.amountCents,
    stripeSessionId: reusable.stripeSessionId ?? null,
    stripeExpiresAt: reusable.stripeExpiresAt,
  };
}

async function createPaidCheckout(
  ctx: MutationCtx,
  draft: CheckoutDraft,
  price: CheckoutPrice,
  now: number,
) {
  if (price.resolvedCode) await reserveResolvedDiscount(ctx, price.resolvedCode);

  const stripeExpiresAt = Math.floor((now + STRIPE_SESSION_TTL_MS) / 1000);
  const seatHeld = draft.event.capacity > 0;
  const expiresAt = now + CHECKOUT_TTL_MS;

  const checkoutId = await ctx.db.insert("checkoutSessions", {
    eventId: draft.event._id,
    attendeeName: draft.name,
    attendeeEmail: draft.email,
    searchText: personSearchText(draft.name, draft.email),
    fieldValues: draft.fieldValues,
    discount: price.discount,
    amountCents: price.amountCents,
    status: "pending",
    detail: {
      kind: "pending",
      seatHeld,
      discountReserved: price.resolvedCode !== undefined,
      attachingUntil: now + SESSION_ATTACH_LEASE_MS,
    },
    submissionKey: draft.submissionKey,
    stripeExpiresAt,
    expiresAt,
    updatedAt: now,
  });

  if (seatHeld) {
    await holdSeat(ctx, draft.event._id);
    await scheduleHoldRelease(ctx, checkoutId, expiresAt);
  }

  return {
    checkoutId,
    amountCents: price.amountCents,
    stripeSessionId: null,
    stripeExpiresAt,
  };
}

async function checkoutByStripeSession(ctx: QueryCtx, stripeSessionId: string) {
  return await ctx.db
    .query("checkoutSessions")
    .withIndex("by_stripe_session", (q) => q.eq("stripeSessionId", stripeSessionId))
    .unique();
}

async function findCheckout(
  ctx: QueryCtx,
  checkoutId: Id<"checkoutSessions"> | undefined,
  stripeSessionId: string | undefined,
) {
  if (checkoutId) return await ctx.db.get("checkoutSessions", checkoutId);

  if (stripeSessionId) return await checkoutByStripeSession(ctx, stripeSessionId);

  return null;
}

/**
 * Validates a public Checkout submission (Verification code, Allowlist, Discount Code, and
 * Capacity), reuses an eligible completed or pending Checkout attempt when possible, and either
 * creates a free Registration or a pending paid Checkout, with a Seat hold when Capacity is
 * limited. A replay of a used Verification code continues only for the same submission key and
 * details, skipping the Allowlist and never spending an attempt on the used code, and only returns
 * that key's Ticket, the Ticket of an earlier payment its first use found already paid, or resumes
 * its own open Checkout without replacing another.
 *
 * When the submission would replace open payments, from its own key or the same email, it writes
 * nothing, leaves the code unused and returns `checkouts-to-close`. The caller closes those Stripe
 * sessions and calls again with their IDs in `closedSessionIds`, which moves the holds to the new
 * Checkout at once, unless Stripe's expiry webhook released them first.
 *
 * @returns `checkout-refused` with a reason when the Event is closed or free, another Checkout for the email is still opening or over the cap, the submission key's Ticket was deleted, or Stripe is not configured; nothing is written in that case.
 * @throws {ConvexError} When the submission key or Participant details are invalid, or when an exhausted Discount Code must roll back writes already made.
 */
export const prepare = internalMutation({
  args: {
    eventSlug: v.string(),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    answers: participantAnswers,
    discountCode: v.optional(v.string()),
    submissionKey: v.string(),
    verificationCode: v.string(),
    verificationRequest: v.string(),
    allowlistRevision: v.union(v.number(), v.null()),
    closedSessionIds: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const submissionKey = args.submissionKey.trim();

    if (!isCheckoutAttemptKey(submissionKey))
      throw new ConvexError("Invalid submission. Reload the page and try again.");

    const loaded = await loadCheckoutDraft(ctx, args, submissionKey);

    if (Result.isFailure(loaded)) return refusedCheckout(loaded.failure);
    const draft = loaded.success;

    const check = await checkSubmissionCode(
      ctx,
      { eventId: draft.event._id, email: draft.email },
      args,
    );

    if (check.kind === "code-rejected") return check;

    const submitted = await submissionFingerprint(ctx, draft, args.discountCode);

    if (
      check.kind === "replayed" &&
      (check.outcome.submissionKey !== submissionKey || check.outcome.fingerprint !== submitted)
    ) {
      return usedVerificationCodeRejected();
    }

    const unusedCodeId = check.kind === "verified" ? check.verificationCodeId : null;
    const now = Date.now();
    const org = await ctx.db.get("organizations", draft.event.orgId);
    const refundPolicyUrl = org?.refundPolicyUrl ?? null;

    if (submitted !== null) {
      const completed = await alreadyBought(
        ctx,
        draft.event._id,
        submissionKey,
        check.kind === "replayed" ? check.outcome.completedCheckoutId : undefined,
      );

      if (completed) {
        const { accessToken } = completed;

        if (!accessToken) {
          return { kind: "checkout-refused" as const, reason: "TicketUnavailable" as const };
        }

        if (unusedCodeId) {
          await consumeVerificationCode(ctx, unusedCodeId, {
            flow: "checkout",
            submissionKey,
            fingerprint: submitted,
          });
        }

        return { kind: "registered" as const, accessToken };
      }
    }

    if (await findConflictingRegistration(ctx, draft.event, draft.email)) {
      return { kind: "already-registered" as const };
    }

    if (unusedCodeId) {
      const gate = await allowlistGate(
        ctx,
        draft.event,
        draft.email,
        unusedCodeId,
        args.allowlistRevision,
      );

      if (gate) return gate;
    }

    const allowed = await loadAllowedAttempts(ctx, draft, draft.attempts, now);

    if (Result.isFailure(allowed)) return refusedCheckout(allowed.failure);
    const attempts = allowed.success;

    const price = await resolveCheckoutPrice(
      ctx,
      draft.event,
      args.discountCode,
      discountHoldsToRelease(attempts, now),
    );

    if (!price) {
      if (!(await hasSeatForAttempt(ctx, draft.event, attempts))) return { kind: "full" as const };

      if (!unusedCodeId) return usedVerificationCodeRejected();

      return (
        (await spendVerificationAttempt(ctx, unusedCodeId)) ?? {
          kind: "discount-code-rejected" as const,
          message: DISCOUNT_CODE_REJECTED_MESSAGE,
        }
      );
    }

    if (price.amountCents > 0 && !env.STRIPE_SECRET_KEY) {
      writeLog(
        "error",
        "Refused a paid registration because Stripe is not configured. Set STRIPE_SECRET_KEY on Convex.",
        { eventId: draft.event._id },
      );

      return { kind: "checkout-refused" as const, reason: "StripeNotConfigured" as const };
    }

    const fingerprint = checkoutFingerprint({
      name: draft.name,
      email: draft.email,
      fieldValues: draft.fieldValues,
      discountCodeId: price.discount?.codeId,
    });

    const chosen = await chooseCheckoutAttempt(
      ctx,
      draft,
      price,
      fingerprint,
      attempts,
      args.closedSessionIds ?? [],
      unusedCodeId === null ? "replayed" : "unused",
      now,
    );

    if (chosen.kind === "checkouts-to-close") {
      return {
        ...chosen,
        eventId: draft.event._id,
        email: draft.email,
        submissionKey,
        fingerprint,
      };
    }

    if (chosen.kind !== "chosen") return chosen;

    if (unusedCodeId) {
      await consumeVerificationCode(ctx, unusedCodeId, {
        flow: "checkout",
        submissionKey,
        fingerprint,
      });
    }

    if (price.amountCents === 0) {
      const accessToken = await completeFreeCheckout(ctx, draft, price, now);

      return { kind: "registered" as const, accessToken };
    }

    if (chosen.reusable) {
      return reusedPaidCheckout(chosen.reusable, draft.event, refundPolicyUrl);
    }

    const created = await createPaidCheckout(ctx, draft, price, now);

    return { ...paidCheckoutResult(draft.event, draft, refundPolicyUrl), ...created };
  },
});

/**
 * Uses up a submission's unused Verification code once closing an earlier payment found it already
 * paid, recording that payment's Checkout so a replay of the same submission returns its Ticket and
 * the code cannot open another Checkout. Returns `accepted` only after consuming the code or
 * confirming a matching replay, and rejects any other state.
 *
 * @throws {ConvexError} When `verificationCode` is malformed.
 */
export const consumeCodeForPaidCheckout = internalMutation({
  args: {
    eventId: v.id("events"),
    email: v.string(),
    submissionKey: v.string(),
    fingerprint: v.string(),
    verificationCode: v.string(),
    verificationRequest: v.string(),
    stripeSessionId: v.string(),
  },
  handler: async (ctx, args) => {
    const check = await checkSubmissionCode(
      ctx,
      { eventId: args.eventId, email: args.email },
      args,
    );

    if (check.kind === "code-rejected") return check;

    if (check.kind === "replayed") {
      if (
        check.outcome.submissionKey !== args.submissionKey ||
        check.outcome.fingerprint !== args.fingerprint
      ) {
        return usedVerificationCodeRejected();
      }

      return { kind: "accepted" as const };
    }

    const paid = await checkoutByStripeSession(ctx, args.stripeSessionId);

    if (paid?.detail.kind !== "completed") return usedVerificationCodeRejected();

    await consumeVerificationCode(ctx, check.verificationCodeId, {
      flow: "checkout",
      submissionKey: args.submissionKey,
      fingerprint: args.fingerprint,
      completedCheckoutId: paid._id,
    });

    return { kind: "accepted" as const };
  },
});

/**
 * Attaches a Stripe Checkout session ID to a Checkout and reports whether the Checkout had already
 * expired or been superseded before attachment.
 */
export const attachSession = internalMutation({
  args: {
    checkoutId: v.id("checkoutSessions"),
    stripeSessionId: v.string(),
  },
  handler: async (ctx, { checkoutId, stripeSessionId }) => {
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (!checkout) return { superseded: true };

    const now = Date.now();
    const state = deriveCheckoutState(checkout, now);

    await applyCheckoutEvent(ctx, checkout, {
      type: "stripe-session-attached",
      now,
      stripeSessionId,
    });

    return { superseded: state.kind === "expired" };
  },
});

/**
 * Expires a pending Checkout whose expiry timestamp has passed, releasing its Seat hold and any
 * reserved Discount Code use.
 */
export const releaseIfLapsed = internalMutation({
  args: { checkoutId: v.id("checkoutSessions") },
  handler: async (ctx, { checkoutId }) => {
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (!checkout) return;

    const now = Date.now();
    const state = deriveCheckoutState(checkout, now);

    if (state.kind !== "pending" || !state.lapsed) return;

    await applyCheckoutEvent(ctx, checkout, { type: "checkout-expired", now });
  },
});

const completionOutcome = v.union(
  v.object({ kind: v.literal("registered"), accessToken: v.string() }),
  v.object({ kind: v.literal("refunded") }),
  v.object({ kind: v.literal("already-completed") }),
  v.object({ kind: v.literal("checkout-missing") }),
  v.object({ kind: v.literal("event-missing") }),
);

/** Outcome of completing a paid Checkout: its Ticket, an overflow refund, a completed Checkout whose Ticket is gone, or a missing Checkout or Event. */
export type CompletionOutcome = Infer<typeof completionOutcome>;

/**
 * Idempotently completes a paid Stripe Checkout by creating its Registration and Ticket, or marks
 * the Checkout for overflow refund when its submission key already has a Ticket, the email already
 * has a conflicting Registration, or the Event, Capacity, or Discount Code can no longer be
 * fulfilled.
 *
 * @returns `registered` with the Ticket access token, `refunded`, `already-completed` when the Ticket is gone, or `checkout-missing` / `event-missing` so the caller can retry.
 */
export const complete = internalMutation({
  args: { stripeSessionId: v.string(), stripePaymentIntentId: v.optional(v.string()) },
  returns: completionOutcome,
  handler: async (ctx, { stripeSessionId, stripePaymentIntentId }): Promise<CompletionOutcome> => {
    const checkout = await checkoutByStripeSession(ctx, stripeSessionId);

    if (!checkout) return { kind: "checkout-missing" };

    if (stripePaymentIntentId) {
      await ctx.db.patch("checkoutSessions", checkout._id, { stripePaymentIntentId });
    }

    const now = Date.now();
    const state = deriveCheckoutState(checkout, now);

    if (state.kind === "refunded") return { kind: "refunded" };

    if (state.kind === "completed") {
      const ticket = await ticketForRegistration(ctx, state.registrationId);

      return ticket
        ? { kind: "registered", accessToken: ticket.accessToken }
        : { kind: "already-completed" };
    }

    const event = await ctx.db.get("events", checkout.eventId);

    if (checkout.deletedEvent || event?.deletingAt !== undefined) {
      await applyCheckoutEvent(ctx, checkout, { type: "checkout-refunded", now, stripeSessionId });

      return { kind: "refunded" };
    }

    if (!event) {
      writeLog(
        "error",
        "Checkout completed for a missing event, so the payment was not applied. Reconcile the Checkout and its missing Event in Convex before refunding anything in Stripe.",
        { checkoutId: checkout._id, stripeSessionId },
      );

      return { kind: "event-missing" };
    }

    const discountCodeId = discountUseToConsume(state);

    const completedForSubmission = await findCompletedForSubmission(
      ctx,
      checkout.eventId,
      checkout.submissionKey,
    );

    const ticketedForSubmission =
      completedForSubmission !== null && completedForSubmission._id !== checkout._id;

    if (
      ticketedForSubmission ||
      (await findConflictingRegistration(ctx, event, checkout.attendeeEmail)) ||
      (discountCodeId !== null && (await isDiscountCodeExhaustedById(ctx, discountCodeId)))
    ) {
      await applyCheckoutEvent(ctx, checkout, { type: "checkout-refunded", now, stripeSessionId });

      return { kind: "refunded" };
    }

    const seatHeld = state.kind === "pending" && state.seatHeld;

    const heldSeatOverbooked =
      seatHeld &&
      event.capacity > 0 &&
      (await readRegistrationCounts(ctx, event._id)).registeredCount >= event.capacity;

    const reserved = seatHeld ? event : await reserveSeats(ctx, event);

    if (heldSeatOverbooked || !reserved) {
      await applyCheckoutEvent(ctx, checkout, { type: "checkout-refunded", now, stripeSessionId });

      return { kind: "refunded" };
    }

    const { accessToken, registrationId } = await confirmRegistration(ctx, {
      event: reserved,
      name: checkout.attendeeName,
      email: checkout.attendeeEmail,
      fieldValues: checkout.fieldValues,
      fromHold: seatHeld,
      amountCents: checkout.amountCents,
    });

    await applyCheckoutEvent(ctx, checkout, {
      type: "checkout-completed",
      now: Date.now(),
      registrationId,
    });

    return { kind: "registered", accessToken };
  },
});

/**
 * Closes the temporary Ticket access-token handoff window on a completed Checkout once
 * `TICKET_HANDOFF_WINDOW_MS` has elapsed, rescheduling itself if invoked early.
 */
export const closeTicketHandoff = internalMutation({
  args: { checkoutId: v.id("checkoutSessions") },
  handler: async (ctx, { checkoutId }) => {
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (checkout?.detail.kind !== "completed" || !checkout.detail.ticketHandoffOpen) return;

    const remainingMs = checkout.detail.completedAt + TICKET_HANDOFF_WINDOW_MS - Date.now();

    if (remainingMs > 0) {
      await ctx.scheduler.runAfter(remainingMs, internal.checkouts.lifecycle.closeTicketHandoff, {
        checkoutId,
      });

      return;
    }

    await applyCheckoutEvent(ctx, checkout, { type: "ticket-handoff-closed", now: Date.now() });
  },
});

/**
 * Expires a pending Checkout identified by Checkout ID or Stripe session ID, releasing its Seat
 * hold and reserved Discount Code use.
 */
export const release = internalMutation({
  args: {
    checkoutId: v.optional(v.id("checkoutSessions")),
    stripeSessionId: v.optional(v.string()),
    reason: v.string(),
  },
  handler: async (ctx, { checkoutId, stripeSessionId }) => {
    const checkout = await findCheckout(ctx, checkoutId, stripeSessionId);

    if (!checkout) return;

    await applyCheckoutEvent(ctx, checkout, { type: "checkout-expired", now: Date.now() });
  },
});

const submittedPayment = v.object({
  kind: v.literal("payment-submitted"),
  stripeSessionId: v.string(),
});

const nothingToCancel = v.object({ kind: v.literal("nothing-to-cancel") });

/** Result of cancelling a Checkout: its Seat hold was released, its payment was already submitted, it is still held because Stripe did not close it, or there was nothing to cancel. */
export const checkoutCancellation = v.union(
  v.object({ kind: v.literal("released") }),
  submittedPayment,
  v.object({ kind: v.literal("still-held") }),
  nothingToCancel,
);

/** Finds what a Checkout has left to cancel: an open Stripe session, a payment already submitted, or nothing, also when the submission key did not open that Checkout. */
export const cancellationTarget = internalQuery({
  args: { submissionKey: v.string(), checkoutId: v.string() },
  returns: v.union(
    v.object({ kind: v.literal("pending"), stripeSessionId: v.string() }),
    submittedPayment,
    nothingToCancel,
  ),
  handler: async (ctx, { submissionKey, checkoutId }) => {
    const id = ctx.db.normalizeId("checkoutSessions", checkoutId);
    const checkout = id && (await ctx.db.get("checkoutSessions", id));

    if (checkout?.submissionKey !== submissionKey || !checkout.stripeSessionId) {
      return { kind: "nothing-to-cancel" as const };
    }

    const { status, stripeSessionId } = checkout;

    switch (status) {
      case "pending":
        return { kind: "pending" as const, stripeSessionId };
      case "completed":
      case "refunded":
        return { kind: "payment-submitted" as const, stripeSessionId };
      case "expired":
        return { kind: "nothing-to-cancel" as const };
      default:
        return casesHandled(status);
    }
  },
});

/**
 * Extends a pending Checkout's expiry and Seat hold window while an asynchronous Stripe payment
 * settles.
 */
export const markProcessing = internalMutation({
  args: { stripeSessionId: v.string() },
  handler: async (ctx, { stripeSessionId }) => {
    const checkout = await checkoutByStripeSession(ctx, stripeSessionId);

    if (!checkout) return;

    await applyCheckoutEvent(ctx, checkout, {
      type: "async-payment-started",
      now: Date.now(),
      holdMs: ASYNC_PAYMENT_HOLD_MS,
    });
  },
});

/** Records that an overflow refund succeeded and triggers refund notifications. */
export const markRefunded = internalMutation({
  args: { checkoutId: v.id("checkoutSessions") },
  handler: async (ctx, { checkoutId }) => {
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (!checkout) return;

    await applyCheckoutEvent(ctx, checkout, { type: "refund-succeeded", now: Date.now() });
  },
});

/** Records that an overflow refund failed or timed out and triggers failure notifications. */
export const markRefundFailed = internalMutation({
  args: { checkoutId: v.id("checkoutSessions") },
  handler: async (ctx, { checkoutId }) => {
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (!checkout) return;

    await applyCheckoutEvent(ctx, checkout, { type: "refund-failed", now: Date.now() });
  },
});

/**
 * Lists up to `LIST_LIMIT` failed overflow refunds for an Event, including Stripe Dashboard URLs
 * when a PaymentIntent ID is recorded and whether results were capped.
 */
export const refundFailuresForEvent = memberQuery({
  permission: "payments:read",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    await requireEventWithMembership(ctx, eventId);

    const failed = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_event_and_status_and_refund", (q) =>
        q.eq("eventId", eventId).eq("status", "refunded").eq("detail.refund.kind", "failed"),
      )
      .take(LIST_LIMIT);

    return {
      refunds: failed.map((checkout) => ({
        checkoutId: checkout._id,
        attendeeName: checkout.attendeeName,
        attendeeEmail: checkout.attendeeEmail,
        amountCents: checkout.amountCents,
        startedAt: checkout._creationTime,
        stripeUrl: checkout.stripePaymentIntentId
          ? stripePaymentDashboardUrl(checkout.stripePaymentIntentId, env.STRIPE_SECRET_KEY)
          : null,
      })),
      capped: failed.length === LIST_LIMIT,
    };
  },
});

/** Expires a batch of lapsed pending Checkouts and reschedules itself while batches remain full. */
export const sweepExpired = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();

    const expired = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_status_and_expiry", (q) => q.eq("status", "pending").lt("expiresAt", now))
      .take(SWEEP_BATCH);

    for (const checkout of expired) {
      await applyCheckoutEventById(ctx, checkout._id, { type: "checkout-expired", now });
    }

    logSweep("Expired unpaid checkouts", { checkoutsExpired: expired.length });

    if (expired.length === SWEEP_BATCH) {
      await ctx.scheduler.runAfter(0, internal.checkouts.lifecycle.sweepExpired, {});
    }
  },
});

/**
 * Returns the public status of a Checkout by Stripe session ID, exposing the Ticket access token
 * only while the post-completion handoff window is open, plus any deleted-Event contact email.
 */
export const statusBySession = publicQuery({
  args: { stripeSessionId: v.string() },
  handler: async (ctx, { stripeSessionId }) => {
    const checkout = await checkoutByStripeSession(ctx, stripeSessionId);

    if (!checkout) return { status: "not_found" as const };

    const state = deriveCheckoutState(checkout, checkout.expiresAt);

    const contact = checkout.deletedEvent
      ? { contactEmail: checkout.deletedEvent.contactEmail }
      : {};

    if (state.kind === "completed") {
      const ticket = await ticketForRegistration(ctx, state.registrationId);

      if (!ticket) return { status: "unavailable" as const, ...contact };

      return {
        status: "completed" as const,
        ...contact,
        accessToken: state.ticketHandoff === "open" ? ticket.accessToken : undefined,
      };
    }

    if (state.kind === "refunded" && state.refundFailed)
      return { status: "refund-failed" as const, ...contact };

    return { status: state.kind, ...contact };
  },
});

/**
 * Checks whether a Stripe Checkout session belongs to this deployment via deployment metadata, a
 * matching `stripeSessionId`, or an unattached or matching Checkout ID.
 */
export const ownsStripeSession = internalQuery({
  args: {
    stripeSessionId: v.string(),
    checkoutId: v.optional(v.string()),
    deployment: v.optional(v.string()),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    if (args.deployment) return args.deployment === env.CONVEX_CLOUD_URL;

    if (await checkoutByStripeSession(ctx, args.stripeSessionId)) return true;

    const checkoutId = args.checkoutId
      ? ctx.db.normalizeId("checkoutSessions", args.checkoutId)
      : null;

    if (!checkoutId) return false;
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    return (
      checkout !== null &&
      (!checkout.stripeSessionId || checkout.stripeSessionId === args.stripeSessionId)
    );
  },
});

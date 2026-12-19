import { v, ConvexError } from "convex/values";
import { Result } from "effect";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { env, internalMutation, internalQuery } from "@/convex/_generated/server";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { memberQuery, publicQuery } from "@/convex/lib/functions";
import { participantAnswers } from "@/convex/tables/events";
import {
  findDiscountCode,
  isDiscountCodeExhaustedById,
  reserveDiscountUse,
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
import { stripePaymentDashboardUrl } from "@/convex/checkouts/stripeDashboard";
import { requireEventWithMembership, requirePublicEventBySlug } from "@/convex/lib/events";
import { isOpenStatus } from "@/shared/event-status";
import { checkoutHoldsSeat, isCheckoutAttemptKey } from "@/shared/checkout-attempt";
import {
  findConflictingRegistration,
  confirmRegistration,
  type FieldValues,
  registrationRejection,
  validateAndBuildFieldValues,
} from "@/convex/lib/registrations";
import { personSchema } from "@/shared/person";
import { isSelectAnswer, type ParticipantAnswerInput } from "@/shared/participant-answers";
import { parseOrThrow } from "@/convex/lib/zodMutations";
import { personSearchText } from "@/convex/lib/tablePages";
import {
  checkVerificationCode,
  consumeVerificationCode,
  spendVerificationAttempt,
} from "@/convex/lib/verificationCodes";
import { DISCOUNT_CODE_REJECTED_MESSAGE } from "@/shared/discount-codes";
import { verificationCodeSchema } from "@/shared/verification-code";
import { orgCountry } from "@/shared/phone";
import { allowlistGate } from "@/convex/lib/allowlist";

function checkoutFingerprint(input: {
  name: string;
  email: string;
  fieldValues: FieldValues;
  discountCodeId?: Id<"discountCodes"> | null;
}): string {
  const answers = Object.entries(input.fieldValues).map(([fieldId, answer]) => {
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

// fallow-ignore-next-line complexity -- the branch sequence mirrors the Checkout states that can still reuse a completed Registration.
async function completedAttemptAccessToken(
  ctx: MutationCtx,
  forSubmission: Doc<"checkoutSessions">[],
  eventId: Id<"events">,
  details: { name: string; email: string; fieldValues: FieldValues; discountCode?: string },
  now: number,
): Promise<string | null> {
  const completed = forSubmission.flatMap((checkout) => {
    const state = deriveCheckoutState(checkout, now);

    return state.kind === "completed" ? [{ checkout, registrationId: state.registrationId }] : [];
  });

  if (completed.length === 0) return null;
  let discountCodeId: Id<"discountCodes"> | undefined;

  if (details.discountCode?.trim()) {
    const codeDoc = await findDiscountCode(ctx, eventId, details.discountCode);

    if (!codeDoc) return null;
    discountCodeId = codeDoc._id;
  }

  const fingerprint = checkoutFingerprint({ ...details, discountCodeId });

  const registrationId = completed.find(
    ({ checkout }) => fingerprintOfCheckout(checkout) === fingerprint,
  )?.registrationId;

  if (!registrationId) return null;

  const ticket = await ctx.db
    .query("tickets")
    .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
    .unique();

  return ticket?.accessToken ?? null;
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

async function loadCheckoutDraft(
  ctx: MutationCtx,
  args: {
    eventSlug: string;
    attendeeName: string;
    attendeeEmail: string;
    answers: Record<string, ParticipantAnswerInput>;
  },
  submissionKey: string,
): Promise<CheckoutDraft> {
  const { event, org } = await requirePublicEventBySlug(ctx, args.eventSlug);

  if (!isOpenStatus(event.status)) {
    throw new ConvexError("Registration is closed for this event");
  }

  if (event.ticketPriceCents <= 0) {
    throw new ConvexError("This event does not require payment");
  }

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

  return {
    event,
    name,
    email,
    fieldValues: fieldValues.success,
    submissionKey,
    attempts,
  };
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

function assertNoAttachedCheckout(competing: Doc<"checkoutSessions">[], now: number): void {
  if (
    competing.some((checkout) => {
      const state = deriveCheckoutState(checkout, now);

      return state.kind === "pending" && state.stripeSession.kind !== "unattached";
    })
  ) {
    throw new ConvexError(
      "A checkout for this email is already in progress. Complete it or try again shortly.",
    );
  }
}

function assertUnderAttemptCap(liveAttempts: Doc<"checkoutSessions">[]): void {
  if (liveAttempts.length >= MAX_PENDING_CHECKOUTS_PER_EMAIL) {
    throw new ConvexError(
      `This email already has ${MAX_PENDING_CHECKOUTS_PER_EMAIL} checkouts in progress. Complete one or try again shortly.`,
    );
  }
}

async function loadAllowedAttempts(
  ctx: MutationCtx,
  draft: CheckoutDraft,
  forSubmission: Doc<"checkoutSessions">[],
  now: number,
): Promise<CheckoutAttempts> {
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

  assertNoAttachedCheckout(competing, now);

  if (draft.event.allowMultipleRegistrationsPerEmail) assertUnderAttemptCap(pendingForEmail);

  return { pendingForSubmission, competing };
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

function assertStripeConfigured(amountCents: number): void {
  if (amountCents > 0 && !env.STRIPE_SECRET_KEY) {
    throw new ConvexError("Stripe is not configured");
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

async function expireSupersededAttempts(
  ctx: MutationCtx,
  attempts: Doc<"checkoutSessions">[],
  reusableId: Id<"checkoutSessions"> | undefined,
  now: number,
): Promise<void> {
  for (const superseded of attempts) {
    if (superseded._id === reusableId) continue;

    await applyCheckoutEventById(ctx, superseded._id, { type: "checkout-superseded", now });
  }
}

async function hasSeatForAttempt(
  ctx: MutationCtx,
  event: Doc<"events">,
  attempts: CheckoutAttempts,
): Promise<boolean> {
  return (await reserveSeats(ctx, event, 1, { releasedHolds: seatHoldCount(attempts) })) !== null;
}

async function chooseCheckoutAttempt(
  ctx: MutationCtx,
  draft: CheckoutDraft,
  price: CheckoutPrice,
  attempts: CheckoutAttempts,
  now: number,
): Promise<{ kind: "full" } | { kind: "chosen"; reusable?: Doc<"checkoutSessions"> }> {
  const fingerprint = checkoutFingerprint({
    name: draft.name,
    email: draft.email,
    fieldValues: draft.fieldValues,
    discountCodeId: price.discount?.codeId,
  });

  const reusable = findReusableCheckout(
    attempts.pendingForSubmission,
    draft.event._id,
    price.amountCents,
    fingerprint,
    now,
  );

  if (!reusable && !(await hasSeatForAttempt(ctx, draft.event, attempts))) {
    return { kind: "full" };
  }

  await expireSupersededAttempts(ctx, supersededAttempts(attempts), reusable?._id, now);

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

  if (price.resolvedCode) await reserveDiscountUse(ctx, price.resolvedCode);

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
  if (price.resolvedCode) await reserveDiscountUse(ctx, price.resolvedCode);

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

  if (seatHeld) await holdSeat(ctx, draft.event._id);

  if (seatHeld) await scheduleHoldRelease(ctx, checkoutId, expiresAt);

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
 * limited.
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
  },
  handler: async (ctx, args) => {
    const submissionKey = args.submissionKey.trim();

    if (!isCheckoutAttemptKey(submissionKey)) throw new ConvexError("Invalid submission");

    const draft = await loadCheckoutDraft(ctx, args, submissionKey);

    const check = await checkVerificationCode(ctx, {
      eventId: draft.event._id,
      email: draft.email,
      code: parseOrThrow(verificationCodeSchema, args.verificationCode),
      request: args.verificationRequest,
    });

    if (check.kind === "code-rejected") return check;

    const now = Date.now();
    const org = await ctx.db.get("organizations", draft.event.orgId);
    const refundPolicyUrl = org?.refundPolicyUrl ?? null;

    const completedAccessToken = await completedAttemptAccessToken(
      ctx,
      draft.attempts,
      draft.event._id,
      {
        name: draft.name,
        email: draft.email,
        fieldValues: draft.fieldValues,
        discountCode: args.discountCode,
      },
      now,
    );

    if (completedAccessToken) {
      await consumeVerificationCode(ctx, check.verificationCodeId);

      return { kind: "registered" as const, accessToken: completedAccessToken };
    }

    if (await findConflictingRegistration(ctx, draft.event, draft.email)) {
      return { kind: "already-registered" as const };
    }

    const gate = await allowlistGate(
      ctx,
      draft.event,
      draft.email,
      check.verificationCodeId,
      args.allowlistRevision,
    );

    if (gate) return gate;

    const attempts = await loadAllowedAttempts(ctx, draft, draft.attempts, now);

    const price = await resolveCheckoutPrice(
      ctx,
      draft.event,
      args.discountCode,
      discountHoldsToRelease(attempts, now),
    );

    if (!price) {
      if (!(await hasSeatForAttempt(ctx, draft.event, attempts))) return { kind: "full" as const };

      return (
        (await spendVerificationAttempt(ctx, check.verificationCodeId)) ?? {
          kind: "discount-code-rejected" as const,
          message: DISCOUNT_CODE_REJECTED_MESSAGE,
        }
      );
    }

    assertStripeConfigured(price.amountCents);

    const chosen = await chooseCheckoutAttempt(ctx, draft, price, attempts, now);

    if (chosen.kind === "full") return chosen;

    await consumeVerificationCode(ctx, check.verificationCodeId);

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

/**
 * Idempotently completes a paid Stripe Checkout by creating its Registration and Ticket, or marks
 * the Checkout for overflow refund when the email already has a conflicting Registration or the
 * Event, Capacity, or Discount Code can no longer be fulfilled.
 */
export const complete = internalMutation({
  args: { stripeSessionId: v.string(), stripePaymentIntentId: v.optional(v.string()) },
  handler: async (ctx, { stripeSessionId, stripePaymentIntentId }) => {
    const checkout = await checkoutByStripeSession(ctx, stripeSessionId);

    if (!checkout) return null;

    if (stripePaymentIntentId) {
      await ctx.db.patch("checkoutSessions", checkout._id, { stripePaymentIntentId });
    }

    const now = Date.now();
    const state = deriveCheckoutState(checkout, now);

    if (state.kind === "refunded") return { refunded: true as const };

    if (state.kind === "completed") {
      const registrationId = state.registrationId;

      const ticket = await ctx.db
        .query("tickets")
        .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
        .unique();

      return ticket ? { accessToken: ticket.accessToken } : { alreadyCompleted: true as const };
    }

    const event = await ctx.db.get("events", checkout.eventId);

    if (checkout.deletedEvent || event?.deletingAt !== undefined) {
      await applyCheckoutEvent(ctx, checkout, { type: "checkout-refunded", now, stripeSessionId });

      return { refunded: true as const };
    }

    if (!event) {
      console.error("Checkout completed for a missing event", checkout._id);

      return null;
    }

    const discountCodeId = discountUseToConsume(state);

    if (
      (await findConflictingRegistration(ctx, event, checkout.attendeeEmail)) ||
      (discountCodeId !== null && (await isDiscountCodeExhaustedById(ctx, discountCodeId)))
    ) {
      await applyCheckoutEvent(ctx, checkout, { type: "checkout-refunded", now, stripeSessionId });

      return { refunded: true as const };
    }

    const seatHeld = state.kind === "pending" && state.seatHeld;

    const heldSeatOverbooked =
      seatHeld && event.capacity > 0 && event.registeredCount >= event.capacity;

    const reserved = seatHeld ? event : await reserveSeats(ctx, event);

    if (heldSeatOverbooked || !reserved) {
      await applyCheckoutEvent(ctx, checkout, { type: "checkout-refunded", now, stripeSessionId });

      return { refunded: true as const };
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

    return { accessToken };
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
      const registrationId = state.registrationId;

      const ticket = await ctx.db
        .query("tickets")
        .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
        .unique();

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

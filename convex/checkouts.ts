import { v, ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { env, internalMutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import {
  consumeDiscountUseById,
  findDiscountCode,
  releaseDiscountUseById,
  reserveDiscountUse,
  resolveDiscount,
} from "./discountCodes";
import { CHECKOUT_ATTEMPTS_READ_LIMIT, LIST_LIMIT, MIN_CHARGE_CENTS } from "./lib/limits";
import {
  assertSeatsAvailable,
  expirePendingCheckout,
  holdSeat,
  MAX_PENDING_CHECKOUTS_PER_EMAIL,
  releaseSeat,
  reserveSeats,
} from "./lib/capacity";
import { requireEventWithMembership, requirePublicEventBySlug } from "./lib/events";
import { isAcceptingRegistrations } from "./lib/eventStatus";
import { isCheckoutAttemptKey } from "./lib/checkoutAttempt";
import {
  assertEmailAvailableForEvent,
  confirmRegistration,
  type FieldValues,
  validateAndBuildFieldValues,
  validateAttendee,
} from "./lib/registrations";

const answerValue = v.union(v.string(), v.boolean(), v.null());

function checkoutFingerprint(input: {
  name: string;
  email: string;
  fieldValues: FieldValues;
  discountCodeId?: Id<"discountCodes"> | null;
}): string {
  return JSON.stringify({
    name: input.name,
    email: input.email,
    fieldValues: input.fieldValues,
    discountCodeId: input.discountCodeId ?? null,
  });
}

function fingerprintOfCheckout(checkout: Doc<"checkoutSessions">): string {
  return checkoutFingerprint({
    name: checkout.attendeeName,
    email: checkout.attendeeEmail,
    fieldValues: checkout.fieldValues,
    discountCodeId: checkout.discountCodeId,
  });
}

// A resubmission of an attempt that already paid and registered (e.g. a stale
// tab, or Back after paying) returns that ticket instead of charging again.
// Checked before resolving the discount: the completed checkout may have used
// the code's last use, so resolving it now would wrongly fail.
// fallow-ignore-next-line complexity
async function completedAttemptAccessToken(
  ctx: MutationCtx,
  forSubmission: Doc<"checkoutSessions">[],
  eventId: Id<"events">,
  details: { name: string; email: string; fieldValues: FieldValues; discountCode?: string },
): Promise<string | null> {
  const completed = forSubmission.filter((c) => c.status === "completed" && c.registrationId);

  if (completed.length === 0) return null;
  let discountCodeId: Id<"discountCodes"> | undefined;

  if (details.discountCode?.trim()) {
    const codeDoc = await findDiscountCode(ctx, eventId, details.discountCode);

    if (!codeDoc) return null;
    discountCodeId = codeDoc._id;
  }

  const fingerprint = checkoutFingerprint({ ...details, discountCodeId });

  const registrationId = completed.find(
    (c) => fingerprintOfCheckout(c) === fingerprint,
  )?.registrationId;

  if (!registrationId) return null;

  const ticket = await ctx.db
    .query("tickets")
    .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
    .unique();

  return ticket?.accessToken ?? null;
}

const CHECKOUT_TTL_MS = 35 * 60 * 1000;

// An async payment method (a bank debit, say) can take days to settle. Once
// Stripe reports the session complete but not paid, the hold is extended so the
// sweep does not give the seat away while the funds are in flight.
const ASYNC_PAYMENT_HOLD_MS = 7 * 24 * 60 * 60 * 1000;

// Stripe requires `expires_at` to be at least 30 minutes ahead at creation.
// Use a buffer so clock skew / latency can't push it under the minimum. The
// local checkout TTL is longer still, so the expiry sweep never races Stripe.
const STRIPE_SESSION_TTL_MS = 32 * 60 * 1000;
const STRIPE_MIN_SESSION_TTL_MS = 30 * 60 * 1000;
const STRIPE_EXPIRY_MARGIN_MS = 30 * 1000;

// fallow-ignore-next-line complexity
function isReusableCheckout(
  checkout: Doc<"checkoutSessions">,
  eventId: Id<"events">,
  amountCents: number,
  fingerprint: string,
  now: number,
): boolean {
  if (checkout.status !== "pending" || checkout.eventId !== eventId) return false;

  if (checkout.expiresAt <= now || checkout.amountCents !== amountCents) return false;
  const stripeRemainingMs = checkout.stripeExpiresAt * 1000 - now;

  // Without a Stripe session yet, a retried create must still satisfy Stripe's
  // minimum expiry; with one, it just has to still be open.
  const minRemainingMs = checkout.stripeSessionId
    ? STRIPE_EXPIRY_MARGIN_MS
    : STRIPE_MIN_SESSION_TTL_MS + STRIPE_EXPIRY_MARGIN_MS;

  if (stripeRemainingMs < minRemainingMs) return false;

  return fingerprintOfCheckout(checkout) === fingerprint;
}

const SWEEP_BATCH = 100;

// A pending checkout created moments ago may still be between `prepare` and
// `attachSession`. Give session creation a short grace period before treating a
// missing `stripeSessionId` as permanent, so a competing request cannot expire
// a Stripe session that is about to be attached.
const SESSION_ATTACH_GRACE_MS = 2 * 60 * 1000;

async function scheduleStripeSessionExpiry(
  ctx: MutationCtx,
  checkout: Doc<"checkoutSessions">,
  stripeSessionId: string,
): Promise<void> {
  await ctx.scheduler.runAfter(0, internal.checkoutsActions.expireSupersededSession, {
    stripeSessionId,
    stripeExpiresAt: checkout.stripeExpiresAt,
  });
}

// Materialises a seat hold's local expiry: the query that advertises "spots
// left" reads the counters only, so a scheduled mutation must free the seat
// when the hold lapses. Queries never read the wall clock.
async function scheduleHoldRelease(
  ctx: MutationCtx,
  checkoutId: Id<"checkoutSessions">,
  expiresAt: number,
  seatHeld: boolean,
): Promise<void> {
  if (!seatHeld) return;

  await ctx.scheduler.runAt(expiresAt, internal.checkouts.releaseIfLapsed, {
    checkoutId,
  });
}

// Marks a pending checkout expired and releases its discount and seat holds. It
// lives in lib/capacity.ts because lazily reclaiming a lapsed hold must use the
// same release path.

export const prepare = internalMutation({
  args: {
    eventSlug: v.string(),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    answers: v.record(v.string(), answerValue),
    discountCode: v.optional(v.string()),
    submissionKey: v.string(),
  },
  handler: async (ctx, args) => {
    const submissionKey = args.submissionKey.trim();

    if (!isCheckoutAttemptKey(submissionKey)) throw new ConvexError("Invalid submission");
    const { event } = await requirePublicEventBySlug(ctx, args.eventSlug);

    if (!isAcceptingRegistrations(event.status)) {
      throw new ConvexError("Registration is closed for this event");
    }

    if (event.ticketPriceCents <= 0) {
      throw new ConvexError("This event does not require payment");
    }

    const { name, email } = validateAttendee(args.attendeeName, args.attendeeEmail);
    const fieldValues = await validateAndBuildFieldValues(ctx, event, args.answers);

    const now = Date.now();

    const forSubmission = (
      await ctx.db
        .query("checkoutSessions")
        .withIndex("by_submission_key", (q) => q.eq("submissionKey", submissionKey))
        .order("desc")
        .take(CHECKOUT_ATTEMPTS_READ_LIMIT)
    ).filter((c) => c.eventId === event._id);

    const completedAccessToken = await completedAttemptAccessToken(ctx, forSubmission, event._id, {
      name,
      email,
      fieldValues,
      discountCode: args.discountCode,
    });

    if (completedAccessToken) {
      return { kind: "registered" as const, accessToken: completedAccessToken };
    }

    // Block a new paid attempt when the Event allows one Registration per email
    // and this email already has one. Completion does not repeat the check, so
    // a payment that goes through after a competing Registration appears is
    // still honoured.
    await assertEmailAvailableForEvent(ctx, event, email);

    // Earlier pending checkouts for this same form submission (double-submit,
    // retry, or an edit before resubmitting). At most one is reused below; the
    // rest are superseded, and their discount holds don't count against this
    // submission's own use of the code.
    const pendingForSubmission = forSubmission.filter((c) => c.status === "pending");

    // With one Registration per email, only one paid attempt per email may be
    // live. A competing checkout with a session, or in its attachment grace
    // period, is refused rather than expired so nobody can cancel another
    // person's payment; an older one with no session is expired and released.
    const competing = event.allowMultipleRegistrationsPerEmail
      ? []
      : (
          await ctx.db
            .query("checkoutSessions")
            .withIndex("by_event_and_email", (q) =>
              q.eq("eventId", event._id).eq("attendeeEmail", email),
            )
            .order("desc")
            .take(CHECKOUT_ATTEMPTS_READ_LIMIT)
        ).filter(
          (c) => c.status === "pending" && c.submissionKey !== submissionKey && c.expiresAt > now,
        );

    if (
      competing.some((c) => c.stripeSessionId || c._creationTime > now - SESSION_ATTACH_GRACE_MS)
    ) {
      throw new ConvexError(
        "A checkout for this email is already in progress. Complete it or try again shortly.",
      );
    }

    // With several Registrations per email, one person could squat on seats by
    // opening attempts they never pay for. Each is short-lived (Stripe's session
    // minimum), but cap the number live at once.
    if (event.allowMultipleRegistrationsPerEmail) {
      const liveAttempts = (
        await ctx.db
          .query("checkoutSessions")
          .withIndex("by_event_and_email", (q) =>
            q.eq("eventId", event._id).eq("attendeeEmail", email),
          )
          .order("desc")
          .take(CHECKOUT_ATTEMPTS_READ_LIMIT)
      ).filter(
        (c) => c.status === "pending" && c.submissionKey !== submissionKey && c.expiresAt > now,
      );

      if (liveAttempts.length >= MAX_PENDING_CHECKOUTS_PER_EMAIL) {
        throw new ConvexError(
          `This email already has ${MAX_PENDING_CHECKOUTS_PER_EMAIL} checkouts in progress. Complete one or try again shortly.`,
        );
      }
    }

    const releasableHolds = [...pendingForSubmission, ...competing].flatMap((c) =>
      c.discountUseReserved && c.discountCodeId ? [c.discountCodeId] : [],
    );

    // Holds this resubmission supersedes free their seats, so they don't count
    // against this attempt's own place.
    const releasedSeatHolds = [...pendingForSubmission, ...competing].filter(
      (c) => c.seatHeld,
    ).length;

    let discountCodeId: Id<"discountCodes"> | undefined;
    let resolvedCode: Doc<"discountCodes"> | undefined;
    let amountCents = event.ticketPriceCents;

    if (args.discountCode?.trim()) {
      // Validate the code, compute the price, and reserve a use now. The hold
      // is released if the checkout expires or is cancelled before payment.
      const resolved = await resolveDiscount(ctx, event, args.discountCode, releasableHolds);
      amountCents = resolved.finalAmountCents;
      discountCodeId = resolved.codeDoc._id;
      resolvedCode = resolved.codeDoc;
    }

    // A discount that drops the price below Stripe's chargeable minimum becomes
    // a free registration rather than an unchargeable (and rejected) checkout.
    if (amountCents > 0 && amountCents < MIN_CHARGE_CENTS) amountCents = 0;

    // A paid checkout needs Stripe. Check before expiring old attempts or
    // reserving a discount use, so a missing key leaves no pending checkout and
    // no held discount behind. Free and fully discounted registrations still
    // complete without a key.
    if (amountCents > 0 && !env.STRIPE_SECRET_KEY) {
      throw new ConvexError("Stripe is not configured");
    }

    // Reuse an in-flight checkout for the same submission instead of opening a
    // second Stripe session, keyed by the client's submission key so distinct
    // registrations sharing an email each get one. The full snapshot is matched,
    // so editing any answer before resubmitting starts a fresh checkout.
    const fingerprint = checkoutFingerprint({ name, email, fieldValues, discountCodeId });

    const reusable =
      amountCents > 0
        ? pendingForSubmission.find((c) =>
            isReusableCheckout(c, event._id, amountCents, fingerprint, now),
          )
        : undefined;

    // A reused checkout already holds its seat, so only a fresh attempt checks
    // capacity. The check runs before Stripe so a full Event creates no session.
    if (!reusable) {
      await assertSeatsAvailable(ctx, event, 1, { releasedHolds: releasedSeatHolds });
    }

    for (const superseded of [...pendingForSubmission, ...competing]) {
      if (superseded._id === reusable?._id) continue;
      await expirePendingCheckout(ctx, superseded, now);

      // Close the old Stripe session too, so it can't be paid after this
      // resubmission issues its own ticket.
      if (superseded.stripeSessionId) {
        await scheduleStripeSessionExpiry(ctx, superseded, superseded.stripeSessionId);
      }
    }

    // Resolve the price (incl. free/100%-off codes) before requiring payments:
    // a fully-discounted registration needs no Stripe account.
    if (amountCents === 0) {
      const { accessToken, registrationId } = await confirmRegistration(ctx, {
        event,
        name,
        email,
        fieldValues,
      });

      if (resolvedCode) await reserveDiscountUse(ctx, resolvedCode);
      // Store the completed attempt so a retry or double-submit of this form
      // returns the ticket it already issued instead of registering again and
      // consuming another discount use.
      await ctx.db.insert("checkoutSessions", {
        eventId: event._id,
        attendeeName: name,
        attendeeEmail: email,
        fieldValues,
        discountCodeId,
        discountUseReserved: false,
        amountCents: 0,
        status: "completed",
        seatHeld: false,
        registrationId,
        submissionKey,
        stripeExpiresAt: Math.floor((now + STRIPE_SESSION_TTL_MS) / 1000),
        expiresAt: now + CHECKOUT_TTL_MS,
        updatedAt: now,
      });

      return { kind: "registered" as const, accessToken };
    }

    const paidResult = {
      kind: "paid" as const,
      attendeeEmail: email,
      eventName: event.name,
      eventSlug: event.slug,
    };

    if (reusable) {
      return {
        ...paidResult,
        checkoutId: reusable._id,
        amountCents: reusable.amountCents,
        stripeSessionId: reusable.stripeSessionId ?? null,
        stripeExpiresAt: reusable.stripeExpiresAt,
      };
    }

    if (resolvedCode) await reserveDiscountUse(ctx, resolvedCode);
    const stripeExpiresAt = Math.floor((now + STRIPE_SESSION_TTL_MS) / 1000);
    // Only a limited Event contends on heldCount; unlimited Events keep the
    // checkout path's writes as they were.
    const seatHeld = event.capacity > 0;
    const expiresAt = now + CHECKOUT_TTL_MS;

    const checkoutId = await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: name,
      attendeeEmail: email,
      fieldValues,
      discountCodeId,
      discountUseReserved: resolvedCode !== undefined,
      amountCents,
      status: "pending",
      seatHeld,
      submissionKey,
      stripeExpiresAt,
      expiresAt,
      updatedAt: now,
    });

    if (seatHeld) await holdSeat(ctx, event._id);

    await scheduleHoldRelease(ctx, checkoutId, expiresAt, seatHeld);

    return {
      ...paidResult,
      checkoutId,
      amountCents,
      stripeSessionId: null,
      stripeExpiresAt,
    };
  },
});

export const attachSession = internalMutation({
  args: {
    checkoutId: v.id("checkoutSessions"),
    stripeSessionId: v.string(),
  },
  handler: async (ctx, { checkoutId, stripeSessionId }) => {
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (!checkout) return;
    await ctx.db.patch("checkoutSessions", checkoutId, {
      stripeSessionId,
      updatedAt: Date.now(),
    });

    // A resubmission superseded this checkout while its session was being
    // created, so nothing will reuse the session: close it on Stripe.
    if (checkout.status === "expired") {
      await scheduleStripeSessionExpiry(ctx, checkout, stripeSessionId);
    }
  },
});

// Frees a seat hold once its local expiry passes. Scheduled at the checkout's
// expiry when the hold is taken, and again when an async payment extends it, so
// a still-pending row found here has really lapsed. The earlier job no-ops when
// the checkout was extended or already settled.
export const releaseIfLapsed = internalMutation({
  args: { checkoutId: v.id("checkoutSessions") },
  handler: async (ctx, { checkoutId }) => {
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (!checkout || checkout.status !== "pending") return;

    const now = Date.now();

    if (checkout.expiresAt > now) return;
    await expirePendingCheckout(ctx, checkout, now);
  },
});

export const complete = internalMutation({
  args: { stripeSessionId: v.string() },
  handler: async (ctx, { stripeSessionId }) => {
    const checkout = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_stripe_session", (q) => q.eq("stripeSessionId", stripeSessionId))
      .unique();

    if (!checkout) return null;

    // Already refunded because the Event filled before this payment landed.
    // Stripe may deliver the webhook again; do not schedule a second refund.
    if (checkout.status === "refunded") return { refunded: true as const };

    if (checkout.status === "completed") {
      const registrationId = checkout.registrationId;

      if (!registrationId) return null;

      const ticket = await ctx.db
        .query("tickets")
        .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
        .unique();

      return ticket ? { accessToken: ticket.accessToken } : null;
    }

    // The payment succeeded, so honour it even if the session was already swept
    // to "expired" by the cron/timeout race — the customer has been charged.
    const event = await ctx.db.get("events", checkout.eventId);

    if (!event) {
      // Nothing left to register against; don't throw, or the webhook would
      // return non-200 and Stripe would retry the same payload forever.
      console.error("Checkout completed for a missing event", checkout._id);

      return null;
    }

    // A live hold is this payment's own place, so it only loses to a Capacity
    // already filled by Registrations (never to other holds, which can only
    // oversubscribe through a reclaimed race). A checkout whose hold lapsed
    // (superseded, swept, async failure) competes for a seat that is still free.
    const reserved = checkout.seatHeld
      ? event.capacity > 0 && event.registeredCount >= event.capacity
        ? null
        : event
      : await reserveSeats(ctx, event);

    if (!reserved) {
      await refundOverflow(ctx, checkout, stripeSessionId);

      return { refunded: true as const };
    }

    // Field values were validated and snapshotted at checkout creation time, so
    // completion never re-validates against (possibly changed) live fields — a
    // post-payment validation error here would strand a paid customer.
    const { accessToken, registrationId } = await confirmRegistration(ctx, {
      event: reserved,
      name: checkout.attendeeName,
      email: checkout.attendeeEmail,
      fieldValues: checkout.fieldValues,
      fromHold: checkout.seatHeld,
    });

    // The discount use was reserved at checkout creation. If the hold is still
    // held it stands in as the consumption; if it was already released by an
    // expiry/sweep race, re-count it now that payment succeeded — without
    // re-enforcing maxUses, which could reject and strand the paid customer.
    if (checkout.discountCodeId && !checkout.discountUseReserved) {
      await consumeDiscountUseById(ctx, checkout.discountCodeId);
    }

    await ctx.db.patch("checkoutSessions", checkout._id, {
      status: "completed",
      registrationId,
      seatHeld: false,
      updatedAt: Date.now(),
    });

    return { accessToken };
  },
});

// Refunds a payment for a seat the Event can no longer give. The customer is
// never left charged without a Registration. The action retries transient
// Stripe failures; the idempotency key makes a retried webhook harmless.
async function refundOverflow(
  ctx: MutationCtx,
  checkout: Doc<"checkoutSessions">,
  stripeSessionId: string,
): Promise<void> {
  const now = Date.now();
  const heldSeat = checkout.seatHeld;

  if (checkout.discountUseReserved && checkout.discountCodeId) {
    await releaseDiscountUseById(ctx, checkout.discountCodeId);
  }

  await ctx.db.patch("checkoutSessions", checkout._id, {
    status: "refunded",
    discountUseReserved: false,
    seatHeld: false,
    updatedAt: now,
  });

  if (heldSeat) await releaseSeat(ctx, checkout.eventId);

  await ctx.scheduler.runAfter(0, internal.checkoutsActions.refundOverflowPayment, {
    checkoutId: checkout._id,
    stripeSessionId,
  });
}

export const release = internalMutation({
  args: {
    checkoutId: v.optional(v.id("checkoutSessions")),
    stripeSessionId: v.optional(v.string()),
    reason: v.string(),
  },
  handler: async (ctx, { checkoutId, stripeSessionId }) => {
    const checkout = checkoutId
      ? await ctx.db.get("checkoutSessions", checkoutId)
      : stripeSessionId
        ? await ctx.db
            .query("checkoutSessions")
            .withIndex("by_stripe_session", (q) => q.eq("stripeSessionId", stripeSessionId))
            .unique()
        : null;

    if (!checkout || checkout.status !== "pending") return;
    await expirePendingCheckout(ctx, checkout, Date.now());
  },
});

// checkout.session.completed with an unpaid payment_status: Stripe has taken
// the payment details but the method clears later. Keep the seat hold alive
// until async_payment_succeeded (completes) or async_payment_failed (releases).
export const markProcessing = internalMutation({
  args: { stripeSessionId: v.string() },
  handler: async (ctx, { stripeSessionId }) => {
    const checkout = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_stripe_session", (q) => q.eq("stripeSessionId", stripeSessionId))
      .unique();

    if (!checkout || checkout.status !== "pending") return;

    const now = Date.now();
    const expiresAt = Math.max(checkout.expiresAt, now + ASYNC_PAYMENT_HOLD_MS);

    await ctx.db.patch("checkoutSessions", checkout._id, {
      expiresAt,
      updatedAt: now,
    });

    await scheduleHoldRelease(ctx, checkout._id, expiresAt, checkout.seatHeld);
  },
});

// Stripe confirmed the refund of an overflow payment. A later confirmation also
// clears any earlier failure record, so the Admin notice stops counting it.
export const markRefunded = internalMutation({
  args: { checkoutId: v.id("checkoutSessions") },
  handler: async (ctx, { checkoutId }) => {
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (!checkout || checkout.status !== "refunded") return;

    const now = Date.now();

    await ctx.db.patch("checkoutSessions", checkoutId, {
      refundedAt: now,
      refundFailedAt: undefined,
      updatedAt: now,
    });
  },
});

// Records a refund that Stripe rejected, that has no PaymentIntent, or whose
// retries are exhausted. The money can then only be moved by hand in Stripe, so
// the dashboard surfaces the count to Admins.
export const markRefundFailed = internalMutation({
  args: { checkoutId: v.id("checkoutSessions") },
  handler: async (ctx, { checkoutId }) => {
    const checkout = await ctx.db.get("checkoutSessions", checkoutId);

    if (!checkout || checkout.status !== "refunded") return;

    await ctx.db.patch("checkoutSessions", checkoutId, {
      refundFailedAt: Date.now(),
      updatedAt: Date.now(),
    });
  },
});

/** Refunded checkouts whose refund to Stripe did not go through. Reads only
 * rows that recorded a failure, so a long list of successful refunds does not
 * hide later failures; `capped` tells the UI the count is a floor. */
export const refundFailuresForEvent = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    await requireEventWithMembership(ctx, eventId);

    const failed = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_event_and_refund_failed_at", (q) =>
        q.eq("eventId", eventId).gt("refundFailedAt", 0),
      )
      .take(LIST_LIMIT);

    return { count: failed.length, capped: failed.length === LIST_LIMIT };
  },
});

export const sweepExpired = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();

    const expired = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_status_and_expiry", (q) => q.eq("status", "pending").lt("expiresAt", now))
      .take(SWEEP_BATCH);

    for (const checkout of expired) {
      await expirePendingCheckout(ctx, checkout, now);
    }

    if (expired.length === SWEEP_BATCH) {
      await ctx.scheduler.runAfter(0, internal.checkouts.sweepExpired, {});
    }
  },
});

// Public: the capability is the unguessable Stripe checkout session id.
// eslint-disable-next-line @convex-dev/require-access-control
export const statusBySession = query({
  args: { stripeSessionId: v.string() },
  handler: async (ctx, { stripeSessionId }) => {
    const checkout = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_stripe_session", (q) => q.eq("stripeSessionId", stripeSessionId))
      .unique();

    if (!checkout) return { status: "not_found" as const };

    if (checkout.status === "completed" && checkout.registrationId) {
      const registrationId = checkout.registrationId;

      const ticket = await ctx.db
        .query("tickets")
        .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
        .unique();

      return {
        status: "completed" as const,
        accessToken: ticket?.accessToken,
      };
    }

    return { status: checkout.status };
  },
});

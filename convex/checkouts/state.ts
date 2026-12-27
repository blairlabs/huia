import type { Doc, Id } from "@/convex/_generated/dataModel";
import { TICKET_HANDOFF_WINDOW_MS } from "@/shared/limits";
import { applied, ignored, rejected } from "@/shared/state-machine";
import type { TransitionResult } from "@/shared/state-machine";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";

/** Persisted lifecycle status discriminant of a Checkout document. */
export type CheckoutStateKind = Doc<"checkoutSessions">["status"];

/**
 * Attachment state of a Stripe Checkout session on a pending Checkout. While `replacing`, the session
 * is being closed for a newer attempt by the same email, and its expiry does not release the holds.
 */
export type StripeSession =
  | { kind: "unattached" }
  | { kind: "attaching"; until: number }
  | { kind: "attached"; id: string }
  | { kind: "replacing"; id: string; until: number };

type CheckoutStateBase = {
  checkoutId: Id<"checkoutSessions">;
  eventId: Id<"events">;
};

/**
 * Derived state of a pending Checkout, including Seat hold status, Discount Code reservation,
 * Stripe session attachment state, expiry timestamp, and whether it has lapsed.
 */
export type PendingCheckoutState = CheckoutStateBase & {
  kind: "pending";
  seatHeld: boolean;
  discountCodeId: Id<"discountCodes"> | null;
  discountReserved: boolean;
  stripeSession: StripeSession;
  expiresAt: number;
  lapsed: boolean;
};

/**
 * Derived state of a completed Checkout, carrying its Registration ID, completion timestamp, and
 * whether the Ticket access-token handoff window is open.
 */
export type CompletedCheckoutState = CheckoutStateBase & {
  kind: "completed";
  registrationId: Id<"registrations">;
  completedAt: number;
  ticketHandoff: "open" | "closed";
};

/**
 * Derived state of an expired Checkout, preserving any associated Discount Code ID for late
 * payment completion.
 */
export type ExpiredCheckoutState = CheckoutStateBase & {
  kind: "expired";
  discountCodeId: Id<"discountCodes"> | null;
};

/** Derived state of a refunded Checkout, tracking whether the overflow refund settled or failed. */
export type RefundedCheckoutState = CheckoutStateBase & {
  kind: "refunded";
  refundSettled: boolean;
  refundFailed: boolean;
};

/** Discriminated union of all derived Checkout lifecycle states. */
export type CheckoutState =
  | PendingCheckoutState
  | CompletedCheckoutState
  | ExpiredCheckoutState
  | RefundedCheckoutState;

/** Discriminated union of domain events that drive Checkout state transitions. */
export type CheckoutEvent =
  | { type: "stripe-session-attached"; now: number; stripeSessionId: string }
  | { type: "async-payment-started"; now: number; holdMs: number }
  | { type: "checkout-completed"; now: number; registrationId: Id<"registrations"> }
  | { type: "checkout-expired"; now: number }
  | { type: "checkout-superseded"; now: number }
  | { type: "replacement-started"; now: number; until: number }
  | { type: "checkout-refunded"; now: number; stripeSessionId: string }
  | { type: "ticket-handoff-closed"; now: number }
  | { type: "refund-succeeded"; now: number }
  | { type: "refund-failed"; now: number };

/** Event type discriminant literal union for `CheckoutEvent`. */
export type CheckoutEventType = CheckoutEvent["type"];

/**
 * Side-effect descriptors emitted by `transitionCheckout` to execute after persisting the
 * Checkout patch.
 */
export type CheckoutEffect =
  | { type: "releaseSeat"; eventId: Id<"events"> }
  | { type: "releaseDiscountUse"; discountCodeId: Id<"discountCodes"> }
  | { type: "consumeDiscountUse"; discountCodeId: Id<"discountCodes"> }
  | { type: "countRevenue" }
  | { type: "scheduleHoldRelease"; checkoutId: Id<"checkoutSessions">; at: number }
  | { type: "scheduleTicketHandoffClose"; checkoutId: Id<"checkoutSessions">; delayMs: number }
  | {
      type: "scheduleOverflowRefund";
      checkoutId: Id<"checkoutSessions">;
      stripeSessionId: string;
    }
  | { type: "expireStripeSession"; stripeSessionId: string }
  | { type: "notifyRefund"; outcome: "refunded" | "refund_failed" };

/** Result of applying a `CheckoutEvent` to a `CheckoutState`. */
export type CheckoutTransition = TransitionResult<
  CheckoutState,
  Partial<Doc<"checkoutSessions">>,
  CheckoutEffect
>;

function stripeSessionState(
  checkout: Doc<"checkoutSessions">,
  now: number,
  { attachingUntil, replacingUntil }: { attachingUntil?: number; replacingUntil?: number },
): StripeSession {
  if (checkout.stripeSessionId) {
    return replacingUntil !== undefined && replacingUntil > now
      ? { kind: "replacing", id: checkout.stripeSessionId, until: replacingUntil }
      : { kind: "attached", id: checkout.stripeSessionId };
  }

  if (attachingUntil !== undefined && attachingUntil > now) {
    return { kind: "attaching", until: attachingUntil };
  }

  return { kind: "unattached" };
}

function refundedState(checkout: Doc<"checkoutSessions">): RefundedCheckoutState {
  return {
    kind: "refunded",
    checkoutId: checkout._id,
    eventId: checkout.eventId,
    refundSettled:
      checkout.detail.kind === "refunded" && checkout.detail.refund.kind === "succeeded",
    refundFailed: checkout.detail.kind === "refunded" && checkout.detail.refund.kind === "failed",
  };
}

/**
 * Projects a `checkoutSessions` document and current epoch timestamp `now` (ms) into a typed
 * `CheckoutState`, computing whether an attachment lease or Checkout expiry has lapsed.
 */
export function deriveCheckoutState(checkout: Doc<"checkoutSessions">, now: number): CheckoutState {
  const base = { checkoutId: checkout._id, eventId: checkout.eventId };

  switch (checkout.detail.kind) {
    case "pending":
      return {
        ...base,
        kind: "pending",
        seatHeld: checkout.detail.seatHeld,
        discountCodeId: checkout.discount?.codeId ?? null,
        discountReserved: checkout.detail.discountReserved,
        stripeSession: stripeSessionState(checkout, now, checkout.detail),
        expiresAt: checkout.expiresAt,
        lapsed: checkout.expiresAt <= now,
      };
    case "completed":
      return {
        ...base,
        kind: "completed",
        registrationId: checkout.detail.registrationId,
        completedAt: checkout.detail.completedAt,
        ticketHandoff: checkout.detail.ticketHandoffOpen ? "open" : "closed",
      };
    case "expired":
      return { ...base, kind: "expired", discountCodeId: checkout.discount?.codeId ?? null };
    case "refunded":
      return refundedState(checkout);
    default:
      return casesHandled(checkout.detail);
  }
}

/**
 * Validates structural invariants of a Checkout document, returning a failure description or
 * `null` when valid.
 */
export function checkoutInvariantError(checkout: Doc<"checkoutSessions">): string | null {
  if (checkout.detail.kind !== checkout.status) {
    return "the checkout detail does not match its status";
  }

  if (
    checkout.detail.kind === "pending" &&
    checkout.detail.discountReserved &&
    !checkout.discount
  ) {
    return "a reserved discount code use has no discount code";
  }

  return null;
}

/**
 * Checks that a Checkout document satisfies its structural invariants.
 *
 * @throws {Error} If the Checkout document violates an invariant.
 */
export function assertCheckoutInvariants(checkout: Doc<"checkoutSessions">): void {
  const error = checkoutInvariantError(checkout);

  if (error) shouldNeverHappen(`Invalid checkout: ${error}`);
}

function refused(state: CheckoutState, event: CheckoutEvent): CheckoutTransition {
  return rejected(state, `A ${state.kind} checkout cannot handle ${event.type}`);
}

function attachStripeSession(
  state: CheckoutState,
  event: { now: number; stripeSessionId: string },
): CheckoutTransition {
  const patch = { stripeSessionId: event.stripeSessionId, updatedAt: event.now };

  if (state.kind === "pending") {
    return applied(
      { ...state, stripeSession: { kind: "attached", id: event.stripeSessionId } },
      {
        ...patch,
        detail: {
          kind: "pending",
          seatHeld: state.seatHeld,
          discountReserved: state.discountReserved,
          attachingUntil: undefined,
        },
      },
      [],
    );
  }

  return applied(
    state,
    patch,
    state.kind === "expired"
      ? [{ type: "expireStripeSession", stripeSessionId: event.stripeSessionId }]
      : [],
  );
}

function reservationEffects(state: PendingCheckoutState): CheckoutEffect[] {
  const effects: CheckoutEffect[] = [];

  if (state.discountReserved && state.discountCodeId !== null) {
    effects.push({ type: "releaseDiscountUse", discountCodeId: state.discountCodeId });
  }

  if (state.seatHeld) effects.push({ type: "releaseSeat", eventId: state.eventId });

  return effects;
}

/**
 * Returns the Discount Code ID whose usage count must be incremented upon Checkout completion, or
 * `null` if no code was used or its use was already reserved while pending.
 */
export function discountUseToConsume(
  state: PendingCheckoutState | ExpiredCheckoutState,
): Id<"discountCodes"> | null {
  return state.kind === "pending" && state.discountReserved ? null : state.discountCodeId;
}

function completeCheckout(
  state: PendingCheckoutState | ExpiredCheckoutState,
  event: { now: number; registrationId: Id<"registrations"> },
): CheckoutTransition {
  const effects: CheckoutEffect[] = [];
  const discountCodeId = discountUseToConsume(state);

  if (discountCodeId !== null) {
    effects.push({ type: "consumeDiscountUse", discountCodeId });
  }

  effects.push(
    { type: "countRevenue" },
    {
      type: "scheduleTicketHandoffClose",
      checkoutId: state.checkoutId,
      delayMs: TICKET_HANDOFF_WINDOW_MS,
    },
  );

  return applied(
    {
      kind: "completed",
      checkoutId: state.checkoutId,
      eventId: state.eventId,
      registrationId: event.registrationId,
      completedAt: event.now,
      ticketHandoff: "open",
    },
    {
      status: "completed",
      detail: {
        kind: "completed",
        registrationId: event.registrationId,
        completedAt: event.now,
        ticketHandoffOpen: true,
      },
      updatedAt: event.now,
    },
    effects,
  );
}

function refundCheckout(
  state: PendingCheckoutState | ExpiredCheckoutState,
  event: { now: number; stripeSessionId: string },
  releaseEffects: CheckoutEffect[],
): CheckoutTransition {
  return applied(
    {
      kind: "refunded",
      checkoutId: state.checkoutId,
      eventId: state.eventId,
      refundSettled: false,
      refundFailed: false,
    },
    {
      status: "refunded",
      detail: { kind: "refunded", refund: { kind: "pending" } },
      updatedAt: event.now,
    },
    [
      ...releaseEffects,
      {
        type: "scheduleOverflowRefund",
        checkoutId: state.checkoutId,
        stripeSessionId: event.stripeSessionId,
      },
    ],
  );
}

function expireCheckout(
  state: PendingCheckoutState,
  now: number,
  stripeEffects: CheckoutEffect[],
): CheckoutTransition {
  return applied(
    {
      kind: "expired",
      checkoutId: state.checkoutId,
      eventId: state.eventId,
      discountCodeId: state.discountCodeId,
    },
    { status: "expired", detail: { kind: "expired" }, updatedAt: now },
    [...reservationEffects(state), ...stripeEffects],
  );
}

function holdUntil(state: PendingCheckoutState, expiresAt: number): CheckoutEffect[] {
  return state.seatHeld
    ? [{ type: "scheduleHoldRelease", checkoutId: state.checkoutId, at: expiresAt }]
    : [];
}

function startReplacement(
  state: PendingCheckoutState,
  event: Extract<CheckoutEvent, { type: "replacement-started" }>,
): CheckoutTransition {
  const { stripeSession } = state;

  if (stripeSession.kind === "unattached" || stripeSession.kind === "attaching") {
    return refused(state, event);
  }

  const expiresAt = Math.max(state.expiresAt, event.until);

  return applied(
    {
      ...state,
      stripeSession: { kind: "replacing", id: stripeSession.id, until: event.until },
      expiresAt,
      lapsed: expiresAt <= event.now,
    },
    {
      detail: {
        kind: "pending",
        seatHeld: state.seatHeld,
        discountReserved: state.discountReserved,
        replacingUntil: event.until,
      },
      expiresAt,
      updatedAt: event.now,
    },
    expiresAt === state.expiresAt ? [] : holdUntil(state, expiresAt),
  );
}

function transitionPending(state: PendingCheckoutState, event: CheckoutEvent): CheckoutTransition {
  switch (event.type) {
    case "stripe-session-attached":
      return attachStripeSession(state, event);
    case "async-payment-started": {
      const expiresAt = Math.max(state.expiresAt, event.now + event.holdMs);

      return applied(
        { ...state, expiresAt, lapsed: expiresAt <= event.now },
        { expiresAt, updatedAt: event.now },
        holdUntil(state, expiresAt),
      );
    }

    case "checkout-completed":
      return completeCheckout(state, event);
    case "replacement-started":
      return startReplacement(state, event);
    case "checkout-expired": {
      if (state.stripeSession.kind !== "replacing") return expireCheckout(state, event.now, []);

      const expiresAt = state.stripeSession.until;

      return applied(
        { ...state, expiresAt, lapsed: false },
        { expiresAt, updatedAt: event.now },
        holdUntil(state, expiresAt),
      );
    }

    case "checkout-superseded":
      return expireCheckout(
        state,
        event.now,
        state.stripeSession.kind === "attached" || state.stripeSession.kind === "replacing"
          ? [{ type: "expireStripeSession", stripeSessionId: state.stripeSession.id }]
          : [],
      );
    case "checkout-refunded":
      return refundCheckout(state, event, reservationEffects(state));
    case "refund-succeeded":
    case "refund-failed":
      return ignored(state);
    case "ticket-handoff-closed":
      return refused(state, event);
    default:
      return casesHandled(event);
  }
}

function transitionCompleted(
  state: CompletedCheckoutState,
  event: CheckoutEvent,
): CheckoutTransition {
  switch (event.type) {
    case "stripe-session-attached":
      return attachStripeSession(state, event);
    case "ticket-handoff-closed":
      return state.ticketHandoff === "closed"
        ? ignored(state)
        : applied(
            { ...state, ticketHandoff: "closed" },
            {
              detail: {
                kind: "completed",
                registrationId: state.registrationId,
                completedAt: state.completedAt,
                ticketHandoffOpen: false,
              },
            },
            [],
          );
    case "async-payment-started":
    case "checkout-expired":
    case "checkout-superseded":
    case "replacement-started":
    case "refund-succeeded":
    case "refund-failed":
      return ignored(state);
    case "checkout-completed":
    case "checkout-refunded":
      return refused(state, event);
    default:
      return casesHandled(event);
  }
}

function transitionExpired(state: ExpiredCheckoutState, event: CheckoutEvent): CheckoutTransition {
  switch (event.type) {
    case "stripe-session-attached":
      return attachStripeSession(state, event);
    case "checkout-completed":
      return completeCheckout(state, event);
    case "checkout-refunded":
      return refundCheckout(state, event, []);
    case "async-payment-started":
    case "checkout-expired":
    case "checkout-superseded":
    case "replacement-started":
    case "refund-succeeded":
    case "refund-failed":
      return ignored(state);
    case "ticket-handoff-closed":
      return refused(state, event);
    default:
      return casesHandled(event);
  }
}

function transitionRefunded(
  state: RefundedCheckoutState,
  event: CheckoutEvent,
): CheckoutTransition {
  switch (event.type) {
    case "stripe-session-attached":
      return attachStripeSession(state, event);
    case "refund-succeeded":
      return state.refundSettled
        ? ignored(state)
        : applied(
            { ...state, refundSettled: true, refundFailed: false },
            {
              detail: { kind: "refunded", refund: { kind: "succeeded", at: event.now } },
              updatedAt: event.now,
            },
            [{ type: "notifyRefund", outcome: "refunded" }],
          );
    case "refund-failed":
      return state.refundFailed
        ? ignored(state)
        : applied(
            { ...state, refundSettled: false, refundFailed: true },
            {
              detail: { kind: "refunded", refund: { kind: "failed", at: event.now } },
              updatedAt: event.now,
            },
            [{ type: "notifyRefund", outcome: "refund_failed" }],
          );
    case "async-payment-started":
    case "checkout-expired":
    case "checkout-superseded":
    case "replacement-started":
      return ignored(state);
    case "checkout-completed":
    case "checkout-refunded":
    case "ticket-handoff-closed":
      return refused(state, event);
    default:
      return casesHandled(event);
  }
}

/**
 * Pure state-machine reducer mapping a `CheckoutState` and `CheckoutEvent` to the next state,
 * database patch fields, and side-effect descriptors.
 */
export function transitionCheckout(state: CheckoutState, event: CheckoutEvent): CheckoutTransition {
  switch (state.kind) {
    case "pending":
      return transitionPending(state, event);
    case "completed":
      return transitionCompleted(state, event);
    case "expired":
      return transitionExpired(state, event);
    case "refunded":
      return transitionRefunded(state, event);
    default:
      return casesHandled(state);
  }
}

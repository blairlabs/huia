import type { Doc, Id } from "@/convex/_generated/dataModel";
import { TICKET_HANDOFF_WINDOW_MS } from "@/shared/limits";
import { applied, ignored, rejected, type TransitionResult } from "@/shared/state-machine";

export type CheckoutStateKind = Doc<"checkoutSessions">["status"];

export type StripeSession =
  | { kind: "unattached" }
  | { kind: "attaching"; until: number }
  | { kind: "attached"; id: string };

type CheckoutStateBase = {
  checkoutId: Id<"checkoutSessions">;
  eventId: Id<"events">;
};

export type PendingCheckoutState = CheckoutStateBase & {
  kind: "pending";
  seatHeld: boolean;
  discountCodeId: Id<"discountCodes"> | null;
  discountReserved: boolean;
  stripeSession: StripeSession;
  expiresAt: number;
  lapsed: boolean;
};

export type CompletedCheckoutState = CheckoutStateBase & {
  kind: "completed";
  registrationId: Id<"registrations">;
  completedAt: number;
  ticketHandoff: "open" | "closed";
};

export type ExpiredCheckoutState = CheckoutStateBase & {
  kind: "expired";
  discountCodeId: Id<"discountCodes"> | null;
};

export type RefundedCheckoutState = CheckoutStateBase & {
  kind: "refunded";
  refundSettled: boolean;
  refundFailed: boolean;
};

export type CheckoutState =
  | PendingCheckoutState
  | CompletedCheckoutState
  | ExpiredCheckoutState
  | RefundedCheckoutState;

export type CheckoutEvent =
  | { type: "stripe-session-attached"; now: number; stripeSessionId: string }
  | { type: "async-payment-started"; now: number; holdMs: number }
  | { type: "checkout-completed"; now: number; registrationId: Id<"registrations"> }
  | { type: "checkout-expired"; now: number }
  | { type: "checkout-superseded"; now: number }
  | { type: "checkout-refunded"; now: number; stripeSessionId: string }
  | { type: "ticket-handoff-closed"; now: number }
  | { type: "refund-succeeded"; now: number }
  | { type: "refund-failed"; now: number };

export type CheckoutEventType = CheckoutEvent["type"];

export type CheckoutEffect =
  | { type: "releaseSeat"; eventId: Id<"events"> }
  | { type: "releaseDiscountUse"; discountCodeId: Id<"discountCodes"> }
  | { type: "consumeDiscountUse"; discountCodeId: Id<"discountCodes"> }
  | { type: "scheduleHoldRelease"; checkoutId: Id<"checkoutSessions">; at: number }
  | { type: "scheduleTicketHandoffClose"; checkoutId: Id<"checkoutSessions">; delayMs: number }
  | {
      type: "scheduleOverflowRefund";
      checkoutId: Id<"checkoutSessions">;
      stripeSessionId: string;
    }
  | { type: "expireStripeSession"; stripeSessionId: string }
  | { type: "notifyRefund"; outcome: "refunded" | "refund_failed" };

export type CheckoutTransition = TransitionResult<
  CheckoutState,
  Partial<Doc<"checkoutSessions">>,
  CheckoutEffect
>;

function stripeSessionState(
  checkout: Doc<"checkoutSessions">,
  now: number,
  attachingUntil: number | undefined,
): StripeSession {
  if (checkout.stripeSessionId) return { kind: "attached", id: checkout.stripeSessionId };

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
        stripeSession: stripeSessionState(checkout, now, checkout.detail.attachingUntil),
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
  }
}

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

export function assertCheckoutInvariants(checkout: Doc<"checkoutSessions">): void {
  const error = checkoutInvariantError(checkout);

  if (error) throw new Error(`Invalid checkout: ${error}`);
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

  effects.push({
    type: "scheduleTicketHandoffClose",
    checkoutId: state.checkoutId,
    delayMs: TICKET_HANDOFF_WINDOW_MS,
  });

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

function transitionPending(state: PendingCheckoutState, event: CheckoutEvent): CheckoutTransition {
  switch (event.type) {
    case "stripe-session-attached":
      return attachStripeSession(state, event);
    case "async-payment-started": {
      const expiresAt = Math.max(state.expiresAt, event.now + event.holdMs);

      return applied(
        { ...state, expiresAt, lapsed: expiresAt <= event.now },
        { expiresAt, updatedAt: event.now },
        state.seatHeld
          ? [{ type: "scheduleHoldRelease", checkoutId: state.checkoutId, at: expiresAt }]
          : [],
      );
    }

    case "checkout-completed":
      return completeCheckout(state, event);
    case "checkout-expired":
      return expireCheckout(state, event.now, []);
    case "checkout-superseded":
      return expireCheckout(
        state,
        event.now,
        state.stripeSession.kind === "attached"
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
    case "refund-succeeded":
    case "refund-failed":
      return ignored(state);
    case "checkout-completed":
    case "checkout-refunded":
      return refused(state, event);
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
    case "refund-succeeded":
    case "refund-failed":
      return ignored(state);
    case "ticket-handoff-closed":
      return refused(state, event);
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
      return ignored(state);
    case "checkout-completed":
    case "checkout-refunded":
    case "ticket-handoff-closed":
      return refused(state, event);
  }
}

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
  }
}

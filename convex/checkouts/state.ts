import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { checkoutHoldsSeat } from "@/shared/checkout-attempt";
import { TICKET_HANDOFF_WINDOW_MS } from "@/shared/limits";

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
  registrationId: Id<"registrations"> | null;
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
  | { type: "stripeSessionAttached"; now: number; stripeSessionId: string }
  | { type: "asyncPaymentProcessing"; now: number; holdMs: number }
  | { type: "checkoutCompleted"; now: number; registrationId: Id<"registrations"> }
  | { type: "checkoutExpired"; now: number }
  | { type: "checkoutRefunded"; now: number; stripeSessionId: string }
  | { type: "ticketHandoffClosed"; now: number }
  | { type: "refundSucceeded"; now: number }
  | { type: "refundFailed"; now: number };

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

export const CHECKOUT_TRANSITIONS: Record<CheckoutStateKind, readonly CheckoutEventType[]> = {
  pending: [
    "stripeSessionAttached",
    "asyncPaymentProcessing",
    "checkoutCompleted",
    "checkoutExpired",
    "checkoutRefunded",
  ],
  completed: ["stripeSessionAttached", "ticketHandoffClosed"],
  expired: ["stripeSessionAttached", "checkoutCompleted"],
  refunded: ["stripeSessionAttached", "refundSucceeded", "refundFailed"],
};

export type CheckoutTransition =
  | {
      allowed: true;
      next: CheckoutState;
      patch: Partial<Doc<"checkoutSessions">>;
      effects: readonly CheckoutEffect[];
    }
  | { allowed: false; reason: string };

export function canApplyCheckoutEvent(kind: CheckoutStateKind, event: CheckoutEventType): boolean {
  return CHECKOUT_TRANSITIONS[kind].includes(event);
}

function stripeSessionState(checkout: Doc<"checkoutSessions">, now: number): StripeSession {
  if (checkout.stripeSessionId) return { kind: "attached", id: checkout.stripeSessionId };

  if (checkout.attachingUntil !== undefined && checkout.attachingUntil > now) {
    return { kind: "attaching", until: checkout.attachingUntil };
  }

  return { kind: "unattached" };
}

function refundedState(checkout: Doc<"checkoutSessions">): RefundedCheckoutState {
  return {
    kind: "refunded",
    checkoutId: checkout._id,
    eventId: checkout.eventId,
    refundSettled: checkout.refundedAt !== undefined,
    refundFailed: checkout.refundFailedAt !== undefined,
  };
}

export function deriveCheckoutState(checkout: Doc<"checkoutSessions">, now: number): CheckoutState {
  const base = { checkoutId: checkout._id, eventId: checkout.eventId };

  switch (checkout.status) {
    case "pending":
      return {
        ...base,
        kind: "pending",
        seatHeld: checkoutHoldsSeat(checkout),
        discountCodeId: checkout.discountCodeId ?? null,
        discountReserved: checkout.discountUseReserved ?? false,
        stripeSession: stripeSessionState(checkout, now),
        expiresAt: checkout.expiresAt,
        lapsed: checkout.expiresAt <= now,
      };
    case "completed":
      return {
        ...base,
        kind: "completed",
        registrationId: checkout.registrationId ?? null,
        ticketHandoff: checkout.ticketHandoffOpen ? "open" : "closed",
      };
    case "expired":
      return { ...base, kind: "expired", discountCodeId: checkout.discountCodeId ?? null };
    case "refunded":
      return refundedState(checkout);
  }
}

export function checkoutInvariantError(checkout: Doc<"checkoutSessions">): string | null {
  if (checkout.status === "completed" && !checkout.registrationId) {
    return "a completed Checkout has no Registration";
  }

  if (checkout.status !== "pending" && checkout.seatHeld) {
    return "only a pending Checkout can hold a Seat";
  }

  if (
    (checkout.status === "expired" || checkout.status === "refunded") &&
    checkout.discountUseReserved === true
  ) {
    return "an expired or refunded Checkout cannot reserve a Discount Code use";
  }

  if (checkout.discountUseReserved === true && !checkout.discountCodeId) {
    return "a reserved Discount Code use has no Discount Code";
  }

  if (checkout.ticketHandoffOpen === true && checkout.status !== "completed") {
    return "only a completed Checkout opens the Ticket handoff";
  }

  if (checkout.completedAt !== undefined && checkout.status !== "completed") {
    return "only a completed Checkout has a completion time";
  }

  if (
    (checkout.refundedAt !== undefined || checkout.refundFailedAt !== undefined) &&
    checkout.status !== "refunded"
  ) {
    return "only a refunded Checkout records a refund outcome";
  }

  return null;
}

export function assertCheckoutInvariants(checkout: Doc<"checkoutSessions">): void {
  const error = checkoutInvariantError(checkout);

  if (error) throw new ConvexError(`Invalid Checkout: ${error}`);
}

function refused(state: CheckoutState, event: CheckoutEvent): CheckoutTransition {
  return {
    allowed: false,
    reason: `A ${state.kind} Checkout cannot handle ${event.type}`,
  };
}

function attachStripeSession(
  state: CheckoutState,
  event: { now: number; stripeSessionId: string },
): CheckoutTransition {
  const patch = {
    stripeSessionId: event.stripeSessionId,
    attachingUntil: undefined,
    updatedAt: event.now,
  };

  if (state.kind === "pending") {
    return {
      allowed: true,
      next: { ...state, stripeSession: { kind: "attached", id: event.stripeSessionId } },
      patch,
      effects: [],
    };
  }

  return {
    allowed: true,
    next: state,
    patch,
    effects:
      state.kind === "expired"
        ? [{ type: "expireStripeSession", stripeSessionId: event.stripeSessionId }]
        : [],
  };
}

function reservationEffects(state: PendingCheckoutState): CheckoutEffect[] {
  const effects: CheckoutEffect[] = [];

  if (state.discountReserved && state.discountCodeId !== null) {
    effects.push({ type: "releaseDiscountUse", discountCodeId: state.discountCodeId });
  }

  if (state.seatHeld) effects.push({ type: "releaseSeat", eventId: state.eventId });

  return effects;
}

function transitionPending(state: PendingCheckoutState, event: CheckoutEvent): CheckoutTransition {
  switch (event.type) {
    case "stripeSessionAttached":
      return attachStripeSession(state, event);
    case "asyncPaymentProcessing": {
      const expiresAt = Math.max(state.expiresAt, event.now + event.holdMs);

      return {
        allowed: true,
        next: { ...state, expiresAt, lapsed: expiresAt <= event.now },
        patch: { expiresAt, updatedAt: event.now },
        effects: state.seatHeld
          ? [{ type: "scheduleHoldRelease", checkoutId: state.checkoutId, at: expiresAt }]
          : [],
      };
    }

    case "checkoutCompleted": {
      const effects: CheckoutEffect[] = [];

      if (state.discountCodeId !== null && !state.discountReserved) {
        effects.push({ type: "consumeDiscountUse", discountCodeId: state.discountCodeId });
      }

      effects.push({
        type: "scheduleTicketHandoffClose",
        checkoutId: state.checkoutId,
        delayMs: TICKET_HANDOFF_WINDOW_MS,
      });

      return {
        allowed: true,
        next: {
          kind: "completed",
          checkoutId: state.checkoutId,
          eventId: state.eventId,
          registrationId: event.registrationId,
          ticketHandoff: "open",
        },
        patch: {
          status: "completed",
          registrationId: event.registrationId,
          seatHeld: false,
          completedAt: event.now,
          ticketHandoffOpen: true,
          updatedAt: event.now,
        },
        effects,
      };
    }

    case "checkoutExpired":
      return {
        allowed: true,
        next: {
          kind: "expired",
          checkoutId: state.checkoutId,
          eventId: state.eventId,
          discountCodeId: state.discountCodeId,
        },
        patch: {
          status: "expired",
          discountUseReserved: false,
          seatHeld: false,
          updatedAt: event.now,
        },
        effects: reservationEffects(state),
      };
    case "checkoutRefunded":
      return {
        allowed: true,
        next: {
          kind: "refunded",
          checkoutId: state.checkoutId,
          eventId: state.eventId,
          refundSettled: false,
          refundFailed: false,
        },
        patch: {
          status: "refunded",
          discountUseReserved: false,
          seatHeld: false,
          updatedAt: event.now,
        },
        effects: [
          ...reservationEffects(state),
          {
            type: "scheduleOverflowRefund",
            checkoutId: state.checkoutId,
            stripeSessionId: event.stripeSessionId,
          },
        ],
      };
    default:
      return refused(state, event);
  }
}

function transitionCompleted(
  state: CompletedCheckoutState,
  event: CheckoutEvent,
): CheckoutTransition {
  switch (event.type) {
    case "stripeSessionAttached":
      return attachStripeSession(state, event);
    case "ticketHandoffClosed":
      return {
        allowed: true,
        next: { ...state, ticketHandoff: "closed" },
        patch: { ticketHandoffOpen: false },
        effects: [],
      };
    default:
      return refused(state, event);
  }
}

function transitionExpired(state: ExpiredCheckoutState, event: CheckoutEvent): CheckoutTransition {
  switch (event.type) {
    case "stripeSessionAttached":
      return attachStripeSession(state, event);
    case "checkoutCompleted": {
      const effects: CheckoutEffect[] = [];

      if (state.discountCodeId !== null) {
        effects.push({ type: "consumeDiscountUse", discountCodeId: state.discountCodeId });
      }

      effects.push({
        type: "scheduleTicketHandoffClose",
        checkoutId: state.checkoutId,
        delayMs: TICKET_HANDOFF_WINDOW_MS,
      });

      return {
        allowed: true,
        next: {
          kind: "completed",
          checkoutId: state.checkoutId,
          eventId: state.eventId,
          registrationId: event.registrationId,
          ticketHandoff: "open",
        },
        patch: {
          status: "completed",
          registrationId: event.registrationId,
          seatHeld: false,
          completedAt: event.now,
          ticketHandoffOpen: true,
          updatedAt: event.now,
        },
        effects,
      };
    }

    default:
      return refused(state, event);
  }
}

function transitionRefunded(
  state: RefundedCheckoutState,
  event: CheckoutEvent,
): CheckoutTransition {
  switch (event.type) {
    case "stripeSessionAttached":
      return attachStripeSession(state, event);
    case "refundSucceeded":
      return state.refundSettled
        ? { allowed: true, next: state, patch: {}, effects: [] }
        : {
            allowed: true,
            next: { ...state, refundSettled: true, refundFailed: false },
            patch: { refundedAt: event.now, refundFailedAt: undefined, updatedAt: event.now },
            effects: [{ type: "notifyRefund", outcome: "refunded" }],
          };
    case "refundFailed":
      return state.refundFailed
        ? { allowed: true, next: state, patch: {}, effects: [] }
        : {
            allowed: true,
            next: { ...state, refundFailed: true },
            patch: { refundFailedAt: event.now, updatedAt: event.now },
            effects: [{ type: "notifyRefund", outcome: "refund_failed" }],
          };
    default:
      return refused(state, event);
  }
}

export function transitionCheckout(state: CheckoutState, event: CheckoutEvent): CheckoutTransition {
  if (!canApplyCheckoutEvent(state.kind, event.type)) return refused(state, event);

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

import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { releaseDiscountUseById, reserveDiscountUseById } from "@/convex/discountCodes";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import { releaseSeat } from "@/convex/checkouts/seatHold";
import { commitTransition } from "@/convex/lib/commitTransition";
import type { CommittedTransition } from "@/convex/lib/commitTransition";
import {
  assertCheckoutInvariants,
  deriveCheckoutState,
  transitionCheckout,
} from "@/convex/checkouts/state";
import type { CheckoutEffect, CheckoutEvent, CheckoutState } from "@/convex/checkouts/state";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";
import { Result } from "effect";

/** A Checkout transition that was applied or ignored; callers guard every event a Checkout's state would refuse. */
export type CommittedCheckoutTransition = CommittedTransition<
  CheckoutState,
  Partial<Doc<"checkoutSessions">>,
  CheckoutEffect
>;

/** Schedule the lapsed-hold release job for a pending Checkout at the given epoch timestamp in milliseconds. */
export async function scheduleHoldRelease(
  ctx: MutationCtx,
  checkoutId: Id<"checkoutSessions">,
  at: number,
): Promise<void> {
  await ctx.scheduler.runAt(at, internal.checkouts.lifecycle.releaseIfLapsed, { checkoutId });
}

/** Schedule immediate expiry of a superseded Stripe Checkout session. */
export async function scheduleStripeSessionExpiry(
  ctx: MutationCtx,
  args: { stripeSessionId: string; stripeExpiresAt: number },
): Promise<void> {
  await ctx.scheduler.runAfter(0, internal.checkouts.actions.expireSupersededSession, args);
}

async function notifyRefund(
  ctx: MutationCtx,
  checkout: Doc<"checkoutSessions">,
  outcome: "refunded" | "refund_failed",
): Promise<void> {
  await ctx.scheduler.runAfter(0, internal.communications.emails.sendCheckoutRefund, {
    checkoutId: checkout._id,
    outcome,
  });
  const event = await ctx.db.get("events", checkout.eventId);

  const orgId = event?.orgId ?? checkout.deletedEvent?.orgId;

  if (!orgId) return;

  await scheduleEventNotification(ctx, {
    orgId,
    kind: outcome === "refunded" ? "payment.refunded" : "payment.refund_failed",
    event: event ?? undefined,
    eventName: checkout.deletedEvent?.name,
    person: checkout.attendeeName,
    amountCents: checkout.amountCents,
    url: event ? eventDashboardUrl(event._id, "participants") : undefined,
  });
}

async function runEffect(
  ctx: MutationCtx,
  checkout: Doc<"checkoutSessions">,
  effect: CheckoutEffect,
): Promise<void> {
  switch (effect.type) {
    case "releaseSeat":
      await releaseSeat(ctx, effect.eventId);

      return;
    case "releaseDiscountUse":
      await releaseDiscountUseById(ctx, effect.discountCodeId);

      return;
    case "consumeDiscountUse":
      if ((await reserveDiscountUseById(ctx, effect.discountCodeId)).kind === "exhausted") {
        shouldNeverHappen("Checkout completion consumed an exhausted Discount Code");
      }

      return;
    case "scheduleHoldRelease":
      await scheduleHoldRelease(ctx, effect.checkoutId, effect.at);

      return;
    case "scheduleTicketHandoffClose":
      await ctx.scheduler.runAfter(
        effect.delayMs,
        internal.checkouts.lifecycle.closeTicketHandoff,
        { checkoutId: effect.checkoutId },
      );

      return;
    case "scheduleOverflowRefund":
      await ctx.scheduler.runAfter(0, internal.checkouts.actions.refundOverflowPayment, {
        checkoutId: effect.checkoutId,
        stripeSessionId: effect.stripeSessionId,
      });

      return;
    case "expireStripeSession":
      await scheduleStripeSessionExpiry(ctx, {
        stripeSessionId: effect.stripeSessionId,
        stripeExpiresAt: checkout.stripeExpiresAt,
      });

      return;
    case "notifyRefund":
      await notifyRefund(ctx, checkout, effect.outcome);

      return;
    default:
      return casesHandled(effect);
  }
}

/**
 * Derive the Checkout state at `event.now`, apply `event`, validate invariants before patching, and run any resulting effects.
 *
 * @throws {Error} A defect when the Checkout's state refuses `event`; every caller checks the state before sending an event it could refuse.
 */
export async function applyCheckoutEvent(
  ctx: MutationCtx,
  checkout: Doc<"checkoutSessions">,
  event: CheckoutEvent,
): Promise<CommittedCheckoutTransition> {
  const committed = await commitTransition(
    transitionCheckout(deriveCheckoutState(checkout, event.now), event),
    async (fields) => {
      assertCheckoutInvariants({ ...checkout, ...fields });
      await ctx.db.patch("checkoutSessions", checkout._id, fields);
    },
    async (effect) => await runEffect(ctx, checkout, effect),
  );

  if (Result.isFailure(committed)) return shouldNeverHappen(committed.failure.reason);

  return committed.success;
}

/** Load a Checkout by ID and apply `event`, returning `null` if the Checkout does not exist. */
export async function applyCheckoutEventById(
  ctx: MutationCtx,
  checkoutId: Id<"checkoutSessions">,
  event: CheckoutEvent,
): Promise<CommittedCheckoutTransition | null> {
  const checkout = await ctx.db.get("checkoutSessions", checkoutId);

  return checkout ? await applyCheckoutEvent(ctx, checkout, event) : null;
}

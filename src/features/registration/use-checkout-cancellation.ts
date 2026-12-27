import { useEffect, useEffectEvent, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAction } from "convex/react";
import { Result } from "effect";
import { api } from "@/convex/_generated/api";
import { currentCheckoutAttempt } from "@/features/registration/checkout-attempt";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { clientRequest, runClientEffect } from "@/lib/run-client-effect";

/** Search marker Stripe's cancel link puts on the registration page; it names no Checkout. */
export type CheckoutReturn = "cancelled" | undefined;

/**
 * Cancels this tab's Checkout when `checkoutReturn` says the visitor came back through Stripe's cancel link,
 * and opens the payment result when it was already paid. Removes the marker from the address first,
 * so reloading cannot cancel a later Checkout. A visitor whose tab opened no Checkout cancels nothing.
 */
export function useCheckoutCancellation(event: string, checkoutReturn: CheckoutReturn): void {
  const cancelCheckout = useAction(api.checkouts.actions.cancelCheckout);
  const navigate = useNavigate();
  const started = useRef(false);

  const cancelOnReturn = useEffectEvent(async () => {
    if (checkoutReturn === undefined || started.current) return;

    started.current = true;

    const submissionKey = currentCheckoutAttempt(event);

    void navigate({
      to: "/events/$event/register",
      params: { event },
      search: {},
      replace: true,
      resetScroll: false,
    });

    if (submissionKey === null) return;

    const cancelled = await runClientEffect(clientRequest(() => cancelCheckout({ submissionKey })));

    if (Result.isFailure(cancelled)) return reportUnexpectedError(cancelled.failure.cause);

    if (cancelled.success.kind === "payment-submitted") {
      await navigate({
        to: "/events/$event/success",
        params: { event },
        search: { cs: cancelled.success.stripeSessionId },
        replace: true,
      });
    }
  });

  useEffect(() => {
    void cancelOnReturn();
  }, []);
}

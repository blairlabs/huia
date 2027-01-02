import { useEffect, useEffectEvent, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAction } from "convex/react";
import { Result } from "effect";
import { api } from "@/convex/_generated/api";
import { currentCheckoutAttempt } from "@/features/registration/checkout-attempt";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { clientRequest, runClientEffect } from "@/lib/run-client-effect";

const cancellations = new Map<string, Promise<boolean>>();

/** Waits for a cancellation this page started for the Event, and returns `false` when it opened a payment result instead of leaving the visitor on the form. */
export async function checkoutCancellationSettled(event: string): Promise<boolean> {
  return (await cancellations.get(event)) ?? true;
}

/**
 * Cancels the Checkout that Stripe's cancel link names, if this tab opened it, and opens the payment
 * result when it was already paid. Removes the Checkout from the address first, so reloading does
 * not cancel it again. A tab that did not open that Checkout cancels nothing.
 */
export function useCheckoutCancellation(event: string, checkoutId: string | undefined): void {
  const cancelCheckout = useAction(api.checkouts.actions.cancelCheckout);
  const navigate = useNavigate();
  const started = useRef(false);
  const mounted = useRef(true);

  async function cancelOnReturn(cancelledId: string): Promise<boolean> {
    const submissionKey = currentCheckoutAttempt(event);

    void navigate({
      to: "/events/$event/register",
      params: { event },
      search: {},
      replace: true,
      resetScroll: false,
    });

    if (submissionKey === null) return true;

    const cancelled = await runClientEffect(
      clientRequest(() => cancelCheckout({ submissionKey, checkoutId: cancelledId })),
    );

    if (Result.isFailure(cancelled)) {
      reportUnexpectedError(cancelled.failure.cause);

      return true;
    }

    if (cancelled.success.kind !== "payment-submitted" || !mounted.current) return true;

    await navigate({
      to: "/events/$event/success",
      params: { event },
      search: { cs: cancelled.success.stripeSessionId },
      replace: true,
    });

    return false;
  }

  const startCancellation = useEffectEvent(() => {
    if (checkoutId === undefined || started.current) return;

    started.current = true;

    const pending = cancelOnReturn(checkoutId).finally(() => {
      if (cancellations.get(event) === pending) cancellations.delete(event);
    });

    cancellations.set(event, pending);
  });

  useEffect(() => {
    mounted.current = true;
    startCancellation();

    return () => {
      mounted.current = false;
    };
  }, []);
}

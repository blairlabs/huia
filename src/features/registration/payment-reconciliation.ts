import { Clock, Data, Effect, FiberSet } from "effect";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { untilAborted } from "@/lib/until-aborted";

const CHECK_INTERVAL_MS = 15_000;
const POLLING_WINDOW_MS = 5 * 60_000;

type ReconciledPayment = FunctionReturnType<typeof api.checkouts.actions.reconcilePayment>;

type PageVisibility = EventTarget & Pick<Document, "visibilityState">;

/** Expected failure when the payment reconciliation request rejects. */
export class PaymentReconciliationError extends Data.TaggedError("PaymentReconciliationError")<{
  readonly operation: "requestPaymentReconciliation";
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Requests reconciliation of a Stripe Checkout session.
 *
 * @returns The reconciled payment outcome, or fails with `PaymentReconciliationError` carrying the rejection cause.
 */
export function requestPaymentReconciliation(
  reconcile: () => Promise<ReconciledPayment>,
): Effect.Effect<ReconciledPayment, PaymentReconciliationError> {
  return Effect.tryPromise({
    try: reconcile,
    catch: (cause) =>
      new PaymentReconciliationError({
        operation: "requestPaymentReconciliation",
        message: "Could not reconcile the payment. Check the payment status again shortly.",
        cause,
      }),
  });
}

function nextVisibilityChange(page: PageVisibility): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    const onVisibilityChange = () => resume(Effect.void);

    page.addEventListener("visibilitychange", onVisibilityChange, { once: true });

    return Effect.sync(() => page.removeEventListener("visibilitychange", onVisibilityChange));
  });
}

/**
 * Checks a payment at once, every 15 seconds and whenever `page` becomes visible, for five minutes.
 * Nothing is checked while `page` is hidden. A check doesn't wait for earlier ones, so a request
 * that hangs can't hold up the rest. `onFinished` runs at the first check due after the five
 * minutes, and answers still on their way then are passed on when they arrive. Only the first
 * failure is passed on, so a persistent outage yields one report. Aborting `signal` interrupts the
 * polling and every check in flight, so no callback runs afterwards.
 *
 * @returns A program that completes when polling has finished or `signal` aborts, and dies when a
 * callback throws.
 */
export function pollPaymentReconciliation({
  reconcile,
  onReconciled,
  onFirstFailure,
  onFinished,
  page,
  signal,
}: {
  reconcile: () => Promise<ReconciledPayment>;
  onReconciled: (outcome: ReconciledPayment) => void;
  onFirstFailure: (failure: PaymentReconciliationError) => void;
  onFinished: () => void;
  page: PageVisibility;
  signal: AbortSignal;
}): Effect.Effect<void> {
  const poll = Effect.gen(function* () {
    const checks = yield* FiberSet.make<void, never>();
    const deadline = (yield* Clock.currentTimeMillis) + POLLING_WINDOW_MS;
    let failed = false;

    const check = requestPaymentReconciliation(reconcile).pipe(
      Effect.map(onReconciled),
      Effect.catchTag("PaymentReconciliationError", (failure) =>
        Effect.sync(() => {
          if (failed) return;

          failed = true;
          onFirstFailure(failure);
        }),
      ),
    );

    const startCheckUnlessFinished = Effect.gen(function* () {
      if (page.visibilityState !== "visible") return false;

      if ((yield* Clock.currentTimeMillis) >= deadline) return true;

      yield* FiberSet.run(checks, check);

      return false;
    });

    const checkOnInterval = Effect.gen(function* () {
      while (!(yield* startCheckUnlessFinished)) yield* Effect.sleep(CHECK_INTERVAL_MS);
    });

    const checkOnReturn = Effect.gen(function* () {
      do yield* nextVisibilityChange(page);
      while (!(yield* startCheckUnlessFinished));
    });

    const checkUntilFinished = Effect.gen(function* () {
      yield* Effect.raceFirst(checkOnInterval, checkOnReturn);
      onFinished();
      yield* FiberSet.awaitEmpty(checks);
    });

    const untilCheckDies = FiberSet.join(checks);

    yield* Effect.raceFirst(untilCheckDies, checkUntilFinished);
  });

  return Effect.raceFirst(untilAborted(signal), Effect.scoped(poll));
}

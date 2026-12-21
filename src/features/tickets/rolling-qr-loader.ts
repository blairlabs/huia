import { Data, Effect } from "effect";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { transitionRollingQr } from "@/features/tickets/rolling-qr";
import type { RollingQrState, RollingQrTransition } from "@/features/tickets/rolling-qr";

type RollingQrPayload = FunctionReturnType<typeof api.tickets.issueRollingQrPayload>;

/** Expected failure when the Rolling QR payload request rejects. */
export class RollingQrLoadError extends Data.TaggedError("RollingQrLoadError")<{
  readonly operation: "loadRollingQrTransition";
  readonly message: string;
  readonly cause: unknown;
}> {}

function loadRollingQrTransition(
  loadPayload: () => Promise<RollingQrPayload>,
): Effect.Effect<RollingQrTransition, RollingQrLoadError> {
  return Effect.tryPromise({
    try: loadPayload,
    catch: (cause) =>
      new RollingQrLoadError({
        operation: "loadRollingQrTransition",
        message: "Could not load the Rolling QR code payload; retrying automatically.",
        cause,
      }),
  }).pipe(Effect.map((payload) => transitionRollingQr({ type: "payload-received", ...payload })));
}

function untilAborted(signal: AbortSignal): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    const onAbort = () => resume(Effect.void);

    if (signal.aborted) return onAbort();

    signal.addEventListener("abort", onAbort, { once: true });

    return Effect.sync(() => signal.removeEventListener("abort", onAbort));
  });
}

/**
 * Keeps a Ticket's Rolling QR code fresh until `signal` aborts: loads a payload, shows the state
 * it leads to, waits the transition's refresh delay and loads again. A rejected load is reported
 * and shown as retrying, then retried after the transition's retry delay. No state is shown after
 * `signal` aborts.
 *
 * @returns A program that completes when `signal` aborts, and dies when applying a payload
 * transition throws.
 */
export function refreshRollingQr(
  loadPayload: () => Promise<RollingQrPayload>,
  showState: (state: RollingQrState) => void,
  signal: AbortSignal,
): Effect.Effect<void> {
  return Effect.gen(function* () {
    for (;;) {
      const transition = yield* loadRollingQrTransition(loadPayload).pipe(
        Effect.catchTag("RollingQrLoadError", (failure) =>
          Effect.sync(() => {
            reportUnexpectedError(failure.cause);

            return transitionRollingQr({ type: "refresh-failed" });
          }),
        ),
      );

      if (signal.aborted) return;
      showState(transition.state);

      const [refresh] = transition.effects ?? [];

      if (!refresh) return;

      yield* Effect.sleep(refresh.delayMs);
    }
  }).pipe(Effect.raceFirst(untilAborted(signal)));
}

import { Effect, Result } from "effect";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { clientRequest, untilAborted } from "@/lib/run-client-effect";

/** The shortest delay in milliseconds before a Ticket requests another Rolling QR payload. */
export const QR_MINIMUM_REFRESH_DELAY_MS = 1_000;

/**
 * Extra milliseconds added to the server-reported time until expiry when computing the next
 * Rolling QR refresh delay.
 */
export const QR_REFRESH_BUFFER_MS = 250;

/** Milliseconds to wait before retrying a failed Rolling QR refresh. */
export const QR_RETRY_DELAY_MS = 5_000;

/**
 * The Rolling QR display state on a Ticket: loading, ready with a payload, or retrying after a
 * refresh failure.
 */
export type RollingQrState =
  | { kind: "loading" }
  | { kind: "ready"; payload: string }
  | { kind: "refresh-error-retrying" };

type RollingQrPayload = FunctionReturnType<typeof api.ticketActions.issueRollingQrPayload>;

/**
 * Keeps a Ticket's Rolling QR code fresh until `signal` aborts: loads a payload, shows the state
 * it leads to, waits its refresh delay and loads again. A rejected load is reported and shown as
 * retrying, then retried after the retry delay. Aborting `signal` interrupts the loop, so no load
 * starts and no state is shown afterwards.
 *
 * @returns A program that completes when `signal` aborts, and dies when a payload is malformed.
 */
export function refreshRollingQr(
  loadPayload: () => Promise<RollingQrPayload>,
  showState: (state: RollingQrState) => void,
  signal: AbortSignal,
): Effect.Effect<void> {
  const refreshLoop = Effect.gen(function* () {
    for (;;) {
      const outcome = yield* Effect.result(clientRequest(loadPayload));

      if (Result.isFailure(outcome)) {
        reportUnexpectedError(outcome.failure.cause);
        showState({ kind: "refresh-error-retrying" });
        yield* Effect.sleep(QR_RETRY_DELAY_MS);
        continue;
      }

      const { payload, expiresAt, serverTime } = outcome.success;

      if (payload === null || expiresAt === null) {
        showState({ kind: "loading" });
        yield* Effect.sleep(QR_MINIMUM_REFRESH_DELAY_MS);
        continue;
      }

      const delayMs = Math.max(
        QR_MINIMUM_REFRESH_DELAY_MS,
        expiresAt - serverTime + QR_REFRESH_BUFFER_MS,
      );

      showState({ kind: "ready", payload });
      yield* Effect.sleep(delayMs);
    }
  });

  return Effect.raceFirst(untilAborted(signal), refreshLoop);
}

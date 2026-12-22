import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { appliedWithEffects } from "@/shared/state-machine";
import type { AppliedTransition } from "@/shared/state-machine";
import { casesHandled } from "@/shared/defects";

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

type PayloadReceived = FunctionReturnType<typeof api.ticketActions.issueRollingQrPayload> & {
  type: "payload-received";
};

/** The events that drive the Rolling QR state machine: a received payload or a failed refresh. */
export type RollingQrEvent = PayloadReceived | { type: "refresh-failed" };

/**
 * A side effect returned by a Rolling QR transition, scheduling the next refresh after `delayMs`
 * milliseconds.
 */
export type RollingQrEffect = { type: "refreshAfter"; delayMs: number };

/** A Rolling QR state transition together with the refresh effect that should follow it. */
export type RollingQrTransition = AppliedTransition<RollingQrState, never, RollingQrEffect>;

/** Returns the initial loading state for a Ticket's Rolling QR code. */
export function initialRollingQrState(): RollingQrState {
  return { kind: "loading" };
}

/**
 * Advances the Rolling QR state for an event and returns the refresh delay applied after receipt:
 * a ready payload adds `QR_REFRESH_BUFFER_MS` to the server-reported time until expiry and clamps
 * to `QR_MINIMUM_REFRESH_DELAY_MS`, a missing payload uses the minimum delay, and a failed refresh
 * uses `QR_RETRY_DELAY_MS`.
 */
export function transitionRollingQr(event: RollingQrEvent): RollingQrTransition {
  switch (event.type) {
    case "payload-received":
      return receivePayload(event);
    case "refresh-failed":
      return appliedWithEffects({ kind: "refresh-error-retrying" }, [
        { type: "refreshAfter", delayMs: QR_RETRY_DELAY_MS },
      ]);
    default:
      return casesHandled(event);
  }
}

function receivePayload(event: PayloadReceived): RollingQrTransition {
  if (event.payload === null || event.expiresAt === null) {
    return appliedWithEffects({ kind: "loading" }, [
      { type: "refreshAfter", delayMs: QR_MINIMUM_REFRESH_DELAY_MS },
    ]);
  }

  return appliedWithEffects({ kind: "ready", payload: event.payload }, [
    {
      type: "refreshAfter",
      delayMs: Math.max(
        QR_MINIMUM_REFRESH_DELAY_MS,
        event.expiresAt - event.serverTime + QR_REFRESH_BUFFER_MS,
      ),
    },
  ]);
}

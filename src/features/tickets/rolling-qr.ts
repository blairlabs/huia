import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { appliedWithEffects, type AppliedTransition } from "@/shared/state-machine";

export const QR_MINIMUM_REFRESH_DELAY_MS = 1_000;
export const QR_REFRESH_BUFFER_MS = 250;
export const QR_RETRY_DELAY_MS = 5_000;

export type RollingQrState =
  | { kind: "loading" }
  | { kind: "ready"; payload: string }
  | { kind: "refresh-error-retrying" };

type PayloadReceived = FunctionReturnType<typeof api.tickets.issueRollingQrPayload> & {
  type: "payload-received";
};

export type RollingQrEvent = PayloadReceived | { type: "refresh-failed" };

export type RollingQrEffect = { type: "refreshAfter"; delayMs: number };

export type RollingQrTransition = AppliedTransition<RollingQrState, never, RollingQrEffect>;

export function initialRollingQrState(): RollingQrState {
  return { kind: "loading" };
}

export function transitionRollingQr(event: RollingQrEvent): RollingQrTransition {
  switch (event.type) {
    case "payload-received":
      return receivePayload(event);
    case "refresh-failed":
      return appliedWithEffects({ kind: "refresh-error-retrying" }, [
        { type: "refreshAfter", delayMs: QR_RETRY_DELAY_MS },
      ]);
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

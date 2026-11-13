import type { AppliedTransition } from "@/shared/state-machine";

export const QR_MINIMUM_REFRESH_DELAY_MS = 1_000;
export const QR_REFRESH_BUFFER_MS = 250;
export const QR_RETRY_DELAY_MS = 5_000;

export type RollingQrState =
  | { kind: "loading" }
  | { kind: "ready"; payload: string }
  | { kind: "refresh-error-retrying" };

type PayloadReceived = {
  type: "payload-received";
  payload: string | null;
  expiresAt: number | null;
  serverTime: number;
};

export type RollingQrEvent = PayloadReceived | { type: "refresh-failed" };

export type RollingQrEffect = { type: "refresh-after"; delayMs: number };

export type RollingQrTransition = AppliedTransition<RollingQrState, never, RollingQrEffect>;

export function initialRollingQrState(): RollingQrState {
  return { kind: "loading" };
}

export function transitionRollingQr(event: RollingQrEvent): RollingQrTransition {
  switch (event.type) {
    case "payload-received":
      return receivePayload(event);
    case "refresh-failed":
      return {
        outcome: "applied",
        state: { kind: "refresh-error-retrying" },
        effects: [{ type: "refresh-after", delayMs: QR_RETRY_DELAY_MS }],
      };
  }
}

function receivePayload(event: PayloadReceived): RollingQrTransition {
  if (event.payload === null || event.expiresAt === null) {
    return { outcome: "applied", state: { kind: "loading" }, effects: [] };
  }

  return {
    outcome: "applied",
    state: { kind: "ready", payload: event.payload },
    effects: [
      {
        type: "refresh-after",
        delayMs: Math.max(
          QR_MINIMUM_REFRESH_DELAY_MS,
          event.expiresAt - event.serverTime + QR_REFRESH_BUFFER_MS,
        ),
      },
    ],
  };
}

export const QR_MINIMUM_REFRESH_DELAY_MS = 1_000;
export const QR_REFRESH_BUFFER_MS = 250;
export const QR_RETRY_DELAY_MS = 5_000;

export type RollingQrState =
  | { status: "loading" }
  | { status: "ready"; payload: string }
  | { status: "refresh-error-retrying" };

type PayloadReceived = {
  type: "payload-received";
  payload: string | null;
  expiresAt: number | null;
  serverTime: number;
};

export type RollingQrEvent = PayloadReceived | { type: "refresh-failed" };

export type RollingQrTransition = {
  state: RollingQrState;
  delayMs: number | null;
};

export function initialRollingQr(): RollingQrState {
  return { status: "loading" };
}

export function reduceRollingQr(event: RollingQrEvent): RollingQrTransition {
  switch (event.type) {
    case "payload-received":
      return receivePayload(event);
    case "refresh-failed":
      return { state: { status: "refresh-error-retrying" }, delayMs: QR_RETRY_DELAY_MS };
  }
}

function receivePayload(event: PayloadReceived): RollingQrTransition {
  if (event.payload === null || event.expiresAt === null) {
    return { state: { status: "loading" }, delayMs: null };
  }

  return {
    state: { status: "ready", payload: event.payload },
    delayMs: Math.max(
      QR_MINIMUM_REFRESH_DELAY_MS,
      event.expiresAt - event.serverTime + QR_REFRESH_BUFFER_MS,
    ),
  };
}

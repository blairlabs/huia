import { describe, expect, it } from "vite-plus/test";

import {
  QR_MINIMUM_REFRESH_DELAY_MS,
  QR_REFRESH_BUFFER_MS,
  QR_RETRY_DELAY_MS,
  initialRollingQrState,
  transitionRollingQr,
} from "@/features/tickets/rolling-qr";

describe("rolling QR machine", () => {
  it("starts loading", () => {
    expect(initialRollingQrState()).toEqual({ kind: "loading" });
  });

  it("is ready with the payload and refreshes just after it expires", () => {
    const transition = transitionRollingQr({
      type: "payload-received",
      payload: "rolling-payload",
      expiresAt: 10_000,
      serverTime: 9_000,
    });

    expect(transition.state).toEqual({ kind: "ready", payload: "rolling-payload" });
    expect(transition.effects).toEqual([
      { type: "refreshAfter", delayMs: 1_000 + QR_REFRESH_BUFFER_MS },
    ]);
  });

  it("refreshes no sooner than the minimum delay", () => {
    const transition = transitionRollingQr({
      type: "payload-received",
      payload: "rolling-payload",
      expiresAt: 9_000,
      serverTime: 9_000,
    });

    expect(transition.effects).toEqual([
      { type: "refreshAfter", delayMs: QR_MINIMUM_REFRESH_DELAY_MS },
    ]);
  });

  it("retries after the minimum delay when a payload is temporarily unavailable", () => {
    const transition = transitionRollingQr({
      type: "payload-received",
      payload: null,
      expiresAt: null,
      serverTime: 9_000,
    });

    expect(transition.state).toEqual({ kind: "loading" });
    expect(transition.effects).toEqual([
      { type: "refreshAfter", delayMs: QR_MINIMUM_REFRESH_DELAY_MS },
    ]);
  });

  it("retries after a fixed delay when the refresh fails", () => {
    const transition = transitionRollingQr({ type: "refresh-failed" });

    expect(transition.state).toEqual({ kind: "refresh-error-retrying" });
    expect(transition.effects).toEqual([{ type: "refreshAfter", delayMs: QR_RETRY_DELAY_MS }]);
  });

  it("returns to ready when a retry succeeds", () => {
    const transition = transitionRollingQr({
      type: "payload-received",
      payload: "rolling-payload",
      expiresAt: 10_000,
      serverTime: 9_000,
    });

    expect(transition.state).toEqual({ kind: "ready", payload: "rolling-payload" });
  });
});

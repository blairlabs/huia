import { describe, expect, it } from "vitest";

import {
  QR_MINIMUM_REFRESH_DELAY_MS,
  QR_REFRESH_BUFFER_MS,
  QR_RETRY_DELAY_MS,
  initialRollingQr,
  reduceRollingQr,
} from "./rolling-qr";

describe("rolling QR machine", () => {
  it("starts loading", () => {
    expect(initialRollingQr()).toEqual({ status: "loading" });
  });

  it("is ready with the payload and refreshes just after it expires", () => {
    const transition = reduceRollingQr({
      type: "payload-received",
      payload: "rolling-payload",
      expiresAt: 10_000,
      serverTime: 9_000,
    });

    expect(transition.state).toEqual({ status: "ready", payload: "rolling-payload" });
    expect(transition.delayMs).toBe(1_000 + QR_REFRESH_BUFFER_MS);
  });

  it("refreshes no sooner than the minimum delay", () => {
    const transition = reduceRollingQr({
      type: "payload-received",
      payload: "rolling-payload",
      expiresAt: 9_000,
      serverTime: 9_000,
    });

    expect(transition.delayMs).toBe(QR_MINIMUM_REFRESH_DELAY_MS);
  });

  it("waits for a payload without scheduling another refresh", () => {
    const transition = reduceRollingQr({
      type: "payload-received",
      payload: null,
      expiresAt: null,
      serverTime: 9_000,
    });

    expect(transition.state).toEqual({ status: "loading" });
    expect(transition.delayMs).toBeNull();
  });

  it("retries after a fixed delay when the refresh fails", () => {
    const transition = reduceRollingQr({ type: "refresh-failed" });

    expect(transition.state).toEqual({ status: "refresh-error-retrying" });
    expect(transition.delayMs).toBe(QR_RETRY_DELAY_MS);
  });

  it("returns to ready when a retry succeeds", () => {
    const transition = reduceRollingQr({
      type: "payload-received",
      payload: "rolling-payload",
      expiresAt: 10_000,
      serverTime: 9_000,
    });

    expect(transition.state).toEqual({ status: "ready", payload: "rolling-payload" });
  });
});

import { describe, expect, it } from "vite-plus/test";

import {
  initialPaymentResultState,
  isCompletedPaymentOutcome,
  reducePaymentResult,
  type PaymentResultState,
  type PaymentResultEvent,
} from "@/features/registration/payment-result";

function run(events: readonly PaymentResultEvent[], hasReference = true): PaymentResultState {
  return events.reduce(reducePaymentResult, initialPaymentResultState(hasReference));
}

describe("payment result machine", () => {
  it("starts loading while a payment reference is present", () => {
    expect(run([]).outcome).toEqual({ kind: "loading" });
  });

  it("is missing-reference when the URL carries no payment reference", () => {
    expect(run([], false).outcome).toEqual({ kind: "missing-reference" });
  });

  it("shows the ticket link once the status arrives with an access token", () => {
    const result = run([
      { type: "status-received", status: { status: "completed", accessToken: "ticket-token" } },
    ]);

    expect(result.outcome).toEqual({ kind: "completed-with-token", accessToken: "ticket-token" });
  });

  it("falls back to the confirmation email when the completed status hides the token", () => {
    const result = run([
      { type: "status-received", status: { status: "completed", accessToken: undefined } },
    ]);

    expect(result.outcome).toEqual({ kind: "completed-emailed" });
  });

  it("stays pending while the payment is still being confirmed", () => {
    expect(run([{ type: "status-received", status: { status: "pending" } }]).outcome).toEqual({
      kind: "pending",
    });
  });

  it("fails a pending payment once the checkout times out", () => {
    const result = run([
      { type: "status-received", status: { status: "pending" } },
      { type: "timed-out" },
    ]);

    expect(result.outcome).toEqual({ kind: "failed" });
  });

  it("fails a payment whose status arrives after the timeout", () => {
    const result = run([
      { type: "timed-out" },
      { type: "status-received", status: { status: "pending" } },
    ]);

    expect(result.outcome).toEqual({ kind: "failed" });
  });

  it("keeps a completed payment after the timeout", () => {
    const result = run([
      { type: "status-received", status: { status: "completed", accessToken: "ticket-token" } },
      { type: "timed-out" },
    ]);

    expect(result.outcome).toEqual({ kind: "completed-with-token", accessToken: "ticket-token" });
  });

  it("keeps a refunded payment after the timeout", () => {
    const result = run([
      { type: "status-received", status: { status: "refunded" } },
      { type: "timed-out" },
    ]);

    expect(result.outcome).toEqual({ kind: "refunded" });
  });

  it("fails an expired checkout", () => {
    expect(run([{ type: "status-received", status: { status: "expired" } }]).outcome).toEqual({
      kind: "failed",
    });
  });

  it("fails an unknown checkout", () => {
    expect(run([{ type: "status-received", status: { status: "not_found" } }]).outcome).toEqual({
      kind: "failed",
    });
  });

  it("shows the refund once the event filled up", () => {
    expect(run([{ type: "status-received", status: { status: "refunded" } }]).outcome).toEqual({
      kind: "refunded",
    });
  });

  it("recovers from a timed-out failure when the payment completes", () => {
    const result = run([
      { type: "status-received", status: { status: "pending" } },
      { type: "timed-out" },
      { type: "status-received", status: { status: "completed", accessToken: "ticket-token" } },
    ]);

    expect(result.outcome).toEqual({ kind: "completed-with-token", accessToken: "ticket-token" });
  });

  it("does not walk a completed payment back to pending", () => {
    const result = run([
      { type: "status-received", status: { status: "completed", accessToken: "ticket-token" } },
      { type: "status-received", status: { status: "pending" } },
    ]);

    expect(result.outcome).toEqual({ kind: "completed-with-token", accessToken: "ticket-token" });
  });

  it("treats both completed states as registered", () => {
    expect(isCompletedPaymentOutcome({ kind: "completed-with-token", accessToken: "token" })).toBe(
      true,
    );
    expect(isCompletedPaymentOutcome({ kind: "completed-emailed" })).toBe(true);
    expect(isCompletedPaymentOutcome({ kind: "pending" })).toBe(false);
    expect(isCompletedPaymentOutcome({ kind: "failed" })).toBe(false);
  });
});

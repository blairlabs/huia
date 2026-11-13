import { describe, expect, it } from "vitest";

import {
  initialPaymentResult,
  isCompletedPaymentResult,
  reducePaymentResult,
  type PaymentResult,
  type PaymentResultEvent,
} from "./payment-result";

function run(events: readonly PaymentResultEvent[], hasReference = true): PaymentResult {
  return events.reduce(reducePaymentResult, initialPaymentResult(hasReference));
}

describe("payment result machine", () => {
  it("starts loading while a payment reference is present", () => {
    expect(run([]).state).toEqual({ status: "loading" });
  });

  it("is missing-reference when the URL carries no payment reference", () => {
    expect(run([], false).state).toEqual({ status: "missing-reference" });
  });

  it("shows the ticket link once the status arrives with an access token", () => {
    const result = run([
      { type: "status-received", status: { status: "completed", accessToken: "ticket-token" } },
    ]);

    expect(result.state).toEqual({ status: "completed-with-token", accessToken: "ticket-token" });
  });

  it("falls back to the confirmation email when the completed status hides the token", () => {
    const result = run([
      { type: "status-received", status: { status: "completed", accessToken: undefined } },
    ]);

    expect(result.state).toEqual({ status: "completed-emailed" });
  });

  it("stays pending while the payment is still being confirmed", () => {
    expect(run([{ type: "status-received", status: { status: "pending" } }]).state).toEqual({
      status: "pending",
    });
  });

  it("fails a pending payment once the checkout times out", () => {
    const result = run([
      { type: "status-received", status: { status: "pending" } },
      { type: "timed-out" },
    ]);

    expect(result.state).toEqual({ status: "failed" });
  });

  it("fails a payment whose status arrives after the timeout", () => {
    const result = run([
      { type: "timed-out" },
      { type: "status-received", status: { status: "pending" } },
    ]);

    expect(result.state).toEqual({ status: "failed" });
  });

  it("keeps a completed payment after the timeout", () => {
    const result = run([
      { type: "status-received", status: { status: "completed", accessToken: "ticket-token" } },
      { type: "timed-out" },
    ]);

    expect(result.state).toEqual({ status: "completed-with-token", accessToken: "ticket-token" });
  });

  it("keeps a refunded payment after the timeout", () => {
    const result = run([
      { type: "status-received", status: { status: "refunded" } },
      { type: "timed-out" },
    ]);

    expect(result.state).toEqual({ status: "refunded" });
  });

  it("fails an expired checkout", () => {
    expect(run([{ type: "status-received", status: { status: "expired" } }]).state).toEqual({
      status: "failed",
    });
  });

  it("fails an unknown checkout", () => {
    expect(run([{ type: "status-received", status: { status: "not_found" } }]).state).toEqual({
      status: "failed",
    });
  });

  it("shows the refund once the event filled up", () => {
    expect(run([{ type: "status-received", status: { status: "refunded" } }]).state).toEqual({
      status: "refunded",
    });
  });

  it("recovers from a timed-out failure when the payment completes", () => {
    const result = run([
      { type: "status-received", status: { status: "pending" } },
      { type: "timed-out" },
      { type: "status-received", status: { status: "completed", accessToken: "ticket-token" } },
    ]);

    expect(result.state).toEqual({ status: "completed-with-token", accessToken: "ticket-token" });
  });

  it("does not walk a completed payment back to pending", () => {
    const result = run([
      { type: "status-received", status: { status: "completed", accessToken: "ticket-token" } },
      { type: "status-received", status: { status: "pending" } },
    ]);

    expect(result.state).toEqual({ status: "completed-with-token", accessToken: "ticket-token" });
  });

  it("treats both completed states as registered", () => {
    expect(isCompletedPaymentResult({ status: "completed-with-token", accessToken: "token" })).toBe(
      true,
    );
    expect(isCompletedPaymentResult({ status: "completed-emailed" })).toBe(true);
    expect(isCompletedPaymentResult({ status: "pending" })).toBe(false);
    expect(isCompletedPaymentResult({ status: "failed" })).toBe(false);
  });
});

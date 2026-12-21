import { describe, expect, it, test } from "vite-plus/test";

import {
  initialPaymentResultState,
  isCompletedPaymentOutcome,
  reducePaymentResult,
} from "@/features/registration/payment-result";
import type {
  PaymentResultState,
  PaymentResultEvent,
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

  it("keeps a pending payment pending after timeout", () => {
    const result = run([
      { type: "status-received", status: { status: "pending" } },
      { type: "timed-out" },
    ]);

    expect(result.outcome).toEqual({ kind: "pending" });
  });

  it("keeps a late pending status pending", () => {
    const result = run([
      { type: "timed-out" },
      { type: "status-received", status: { status: "pending" } },
    ]);

    expect(result.outcome).toEqual({ kind: "pending" });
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

  it("verifies a locally expired checkout", () => {
    expect(run([{ type: "status-received", status: { status: "expired" } }]).outcome).toEqual({
      kind: "pending",
    });
  });

  it("verifies an unknown checkout", () => {
    expect(run([{ type: "status-received", status: { status: "not_found" } }]).outcome).toEqual({
      kind: "pending",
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

describe("Stripe reconciliation outcomes", () => {
  it("shows a definitive failure returned by Stripe", () => {
    expect(
      run([
        { type: "status-received", status: { status: "expired" } },
        { type: "reconciled", outcome: "failed" },
      ]).outcome,
    ).toEqual({ kind: "failed" });
  });
  it("explains that a paid Ticket could not be issued", () => {
    expect(
      run([
        { type: "status-received", status: { status: "pending" } },
        { type: "reconciled", outcome: "unavailable" },
      ]).outcome,
    ).toEqual({ kind: "unavailable" });
  });
  it("does not replace a completed Ticket with a late reconciliation failure", () => {
    expect(
      run([
        { type: "status-received", status: { status: "completed", accessToken: "token" } },
        { type: "reconciled", outcome: "failed" },
      ]).outcome,
    ).toEqual({ kind: "completed-with-token", accessToken: "token" });
  });
  it("does not return a settled payment to pending when a slow check answers late", () => {
    expect(
      run([
        { type: "status-received", status: { status: "pending" } },
        { type: "status-received", status: { status: "refund-failed" } },
        { type: "reconciled", outcome: "pending" },
      ]).outcome,
    ).toEqual({ kind: "refund-failed" });
  });
  it("keeps a failure returned by Stripe when the Checkout then expires", () => {
    expect(
      run([
        { type: "status-received", status: { status: "pending" } },
        { type: "reconciled", outcome: "failed" },
        { type: "status-received", status: { status: "expired" } },
      ]).outcome,
    ).toEqual({ kind: "failed" });
  });
  it("shows the Ticket when the payment completes after Stripe reported a failure", () => {
    expect(
      run([
        { type: "status-received", status: { status: "pending" } },
        { type: "reconciled", outcome: "failed" },
        { type: "status-received", status: { status: "completed", accessToken: "token" } },
      ]).outcome,
    ).toEqual({ kind: "completed-with-token", accessToken: "token" });
  });
});

test("directs the buyer to the organisation when a completed Checkout has lost its Ticket", () => {
  expect(run([{ type: "status-received", status: { status: "unavailable" } }]).outcome).toEqual({
    kind: "unavailable",
  });
});

test("a failed refund replaces a previously pending refund message", () => {
  expect(
    run([
      { type: "status-received", status: { status: "refunded" } },
      { type: "status-received", status: { status: "refund-failed" } },
    ]).outcome,
  ).toEqual({ kind: "refund-failed" });
});

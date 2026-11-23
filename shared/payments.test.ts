import { describe, expect, it } from "vite-plus/test";
import { paymentState } from "@/shared/payments";

describe("paymentState", () => {
  it("keeps a Checkout's own status outside a refund", () => {
    for (const status of ["pending", "completed", "expired"] as const) {
      expect(paymentState({ status })).toBe(status);
    }
  });

  it("names a refund by its outcome", () => {
    expect(paymentState({ status: "refunded", refund: "pending" })).toBe("refunding");
    expect(paymentState({ status: "refunded", refund: "succeeded" })).toBe("refunded");
    expect(paymentState({ status: "refunded", refund: "failed" })).toBe("refund-failed");
  });
});

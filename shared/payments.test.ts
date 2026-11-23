import { describe, expect, it } from "vite-plus/test";
import { paymentState } from "@/shared/payments";

describe("paymentState", () => {
  it("keeps a Checkout's own status outside a refund", () => {
    for (const status of ["pending", "completed", "expired"] as const) {
      expect(paymentState({ status, refundedAt: undefined, refundFailedAt: undefined })).toBe(
        status,
      );
    }
  });

  it("splits a refund into refunding, refunded, and refund failed", () => {
    const refund = {
      status: "refunded" as const,
      refundedAt: undefined,
      refundFailedAt: undefined,
    };

    expect(paymentState(refund)).toBe("refunding");
    expect(paymentState({ ...refund, refundedAt: 1 })).toBe("refunded");
    expect(paymentState({ ...refund, refundFailedAt: 1 })).toBe("refund-failed");
  });
});

import { describe, expect, it } from "vite-plus/test";
import { buildPaymentsCsv } from "@/features/payments/payment-csv";
import type { CsvPayment } from "@/features/payments/payment-csv";

const TIME_ZONE = "Pacific/Auckland";

const PAYMENT: CsvPayment = {
  _id: "checkout-1",
  _creationTime: Date.UTC(2026, 0, 2, 3, 4, 5),
  attendeeName: "Ada Lovelace",
  attendeeEmail: "ada@example.com",
  amountCents: 2_000,
  discount: { code: "EARLYBIRD", amountCents: 500 },
  state: "completed",
  disputeStatus: "under_review",
  completedAt: Date.UTC(2026, 0, 2, 3, 6, 0),
  stripePaymentIntentId: "pi_123",
};

describe("buildPaymentsCsv", () => {
  it("writes one line per checkout with amounts, discount, status and dispute", () => {
    expect(buildPaymentsCsv([PAYMENT], TIME_ZONE)).toBe(
      [
        "Checkout ID,Name,Email,Started at (Pacific/Auckland),Status,Amount (NZD),Discount code,Discount (NZD),Completed at (Pacific/Auckland),Payment dispute,Stripe payment",
        "checkout-1,Ada Lovelace,ada@example.com,2026-01-02 16:04,Completed,20.00,EARLYBIRD,5.00,2026-01-02 16:06,Under review,pi_123",
      ].join("\r\n"),
    );
  });

  it("leaves optional columns blank for a pending checkout without a discount", () => {
    expect(
      buildPaymentsCsv(
        [
          {
            ...PAYMENT,
            state: "pending",
            discount: null,
            disputeStatus: null,
            completedAt: null,
            stripePaymentIntentId: null,
          },
        ],
        TIME_ZONE,
        { includeHeader: false },
      ),
    ).toBe("checkout-1,Ada Lovelace,ada@example.com,2026-01-02 16:04,Pending,20.00,,,,,");
  });
});

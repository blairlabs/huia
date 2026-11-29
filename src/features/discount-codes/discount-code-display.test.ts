import { expect, test } from "vite-plus/test";
import {
  compareDiscountOffers,
  formatDiscountOffer,
} from "@/features/discount-codes/discount-code-display";
import type { DiscountCode } from "@/features/discount-codes/discount-code-types";

test("each discount kind displays as an offer without a separate type", () => {
  expect(formatDiscountOffer({ type: "free", value: 0 })).toBe("Free");
  expect(formatDiscountOffer({ type: "amount", value: 500 })).toBe("$5.00 off");
  expect(formatDiscountOffer({ type: "percent", value: 20 })).toBe("20% off");
});

test("offers sort Free first, then amounts and percentages by number rather than by text", () => {
  const offers: Pick<DiscountCode, "type" | "value">[] = [
    { type: "percent", value: 20 },
    { type: "amount", value: 100_000 },
    { type: "free", value: 0 },
    { type: "percent", value: 100 },
    { type: "amount", value: 500 },
    { type: "percent", value: 5 },
    { type: "amount", value: 50 },
    { type: "amount", value: 50_000 },
  ];

  expect(offers.toSorted(compareDiscountOffers).map(formatDiscountOffer)).toEqual([
    "Free",
    "$0.50 off",
    "$5.00 off",
    "$500.00 off",
    "$1,000.00 off",
    "5% off",
    "20% off",
    "100% off",
  ]);
});

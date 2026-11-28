import { expect, test } from "vite-plus/test";
import { formatDiscountOffer } from "@/features/discount-codes/discount-code-display";

test("each discount kind displays as an offer without a separate type", () => {
  expect(formatDiscountOffer({ type: "free", value: 0 })).toBe("Free");
  expect(formatDiscountOffer({ type: "amount", value: 500 })).toBe("$5.00 off");
  expect(formatDiscountOffer({ type: "percent", value: 20 })).toBe("20% off");
});

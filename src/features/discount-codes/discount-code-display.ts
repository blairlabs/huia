import type { DiscountCode } from "@/features/discount-codes/discount-code-types";
import { formatPrice } from "@/shared/money";
import { casesHandled } from "@/shared/defects";

type DiscountOffer = Pick<DiscountCode, "type" | "value">;

const OFFER_ORDER = { free: 0, amount: 1, percent: 2 } satisfies Record<
  DiscountOffer["type"],
  number
>;

/** Formats a Discount Code as a human-readable offer, with amounts in dollars and percentages as a percent off. */
export function formatDiscountOffer({ type, value }: DiscountOffer): string {
  switch (type) {
    case "free":
      return "Free";
    case "percent":
      return `${value}% off`;
    case "amount":
      return `${formatPrice(value)} off`;
    default:
      return casesHandled(type);
  }
}

/** Orders Discount Codes with free offers first, then fixed amounts, then percentages, each ascending by value. */
export function compareDiscountOffers(a: DiscountOffer, b: DiscountOffer): number {
  return OFFER_ORDER[a.type] - OFFER_ORDER[b.type] || a.value - b.value;
}

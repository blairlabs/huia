import type { DiscountCode } from "@/features/discount-codes/discount-code-types";
import { formatPrice } from "@/shared/money";

type DiscountOffer = Pick<DiscountCode, "type" | "value">;

const OFFER_ORDER = { free: 0, amount: 1, percent: 2 } satisfies Record<
  DiscountOffer["type"],
  number
>;

export function formatDiscountOffer({ type, value }: DiscountOffer): string {
  if (type === "free") return "Free";

  if (type === "percent") return `${value}% off`;

  return `${formatPrice(value)} off`;
}

export function compareDiscountOffers(a: DiscountOffer, b: DiscountOffer): number {
  return OFFER_ORDER[a.type] - OFFER_ORDER[b.type] || a.value - b.value;
}

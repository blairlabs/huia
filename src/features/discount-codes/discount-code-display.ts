import type { DiscountCode } from "@/features/discount-codes/discount-code-types";
import { formatPrice } from "@/shared/money";

export function formatDiscountOffer({ type, value }: Pick<DiscountCode, "type" | "value">): string {
  if (type === "free") return "Free";

  if (type === "percent") return `${value}% off`;

  return `${formatPrice(value)} off`;
}

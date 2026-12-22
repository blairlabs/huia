import type { Doc } from "@/convex/_generated/dataModel";
import { formatPrice } from "@/shared/money";
import { casesHandled } from "@/shared/defects";

/** Every kind of Discount Code, in the order the schemas list them. */
export const DISCOUNT_CODE_TYPES = ["percent", "amount", "free"] as const;

/** Determines whether a Discount Code value is a whole percentage, a cent amount or unused. */
export type DiscountCodeType = (typeof DISCOUNT_CODE_TYPES)[number];

/** Minimum length of a Discount Code after trimming surrounding whitespace. */
export const DISCOUNT_CODE_MIN_LENGTH = 8;

const GENERATED_DISCOUNT_CODE_LENGTH = 10;

const GENERATED_DISCOUNT_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Generates a random uppercase Discount Code without easily confused characters such as O and 0. */
export function generateDiscountCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(GENERATED_DISCOUNT_CODE_LENGTH));

  return Array.from(
    bytes,
    (byte) => GENERATED_DISCOUNT_CODE_ALPHABET[byte % GENERATED_DISCOUNT_CODE_ALPHABET.length],
  ).join("");
}

/** Matches a nonempty code using only ASCII letters, digits, hyphens and underscores. */
export const DISCOUNT_CODE_PATTERN = /^[\w-]+$/;

/** Shared form and schema message for an invalid Discount Code use cap. */
export const MAX_USES_MESSAGE = "Max uses must be a whole number of at least 1";

/** Base validation message for discount values, before applying kind-specific limits. */
export const DISCOUNT_VALUE_MESSAGE = "Discount value must be a whole number of 0 or more";

/** Returns an error unless the value is zero for free, a whole percent from 1 to 100, or whole cents from 1 to the ticket price. */
export function discountValueError(
  type: DiscountCodeType,
  value: number,
  ticketPriceCents: number,
): string | null {
  switch (type) {
    case "free":
      return value === 0 ? null : "Free tickets don't take a value; omit it or pass 0";
    case "percent":
      return Number.isInteger(value) && value >= 1 && value <= 100
        ? null
        : "Enter a whole percent between 1 and 100";
    case "amount":
      return Number.isInteger(value) && value >= 1 && value <= ticketPriceCents
        ? null
        : `Amount must be between ${formatPrice(1)} and the ticket price`;
    default:
      return casesHandled(type);
  }
}

/** Availability inputs for a Discount Code, with pending Checkout reservations included in the used count. */
export type DiscountCodeCounters = Pick<
  Doc<"discountCodes">,
  "active" | "maxUses" | "usedCount" | "validFrom" | "validUntil"
>;

/** Availability result for one instant, carrying the relevant timestamp or cap when blocked by a date or usage limit. */
export type DiscountCodeState =
  | { kind: "inactive" }
  | { kind: "scheduled"; validFrom: number }
  | { kind: "active" }
  | { kind: "exhausted"; maxUses: number }
  | { kind: "expired"; validUntil: number };

/** Public rejection message shared by missing and unusable Discount Codes. */
export const DISCOUNT_CODE_REJECTED_MESSAGE = "This discount code is invalid or can't be used";

/** Checks the use cap after subtracting reserved uses of this Discount Code that the current attempt can release. */
export function isDiscountCodeExhausted(
  code: Pick<DiscountCodeCounters, "maxUses" | "usedCount">,
  ownHolds = 0,
): boolean {
  return code.maxUses !== undefined && code.usedCount - ownHolds >= code.maxUses;
}

/** Evaluates inactivity, scheduling, expiry and exhaustion in that order, with an inclusive start and exclusive end. */
export function deriveDiscountCodeState(
  code: DiscountCodeCounters,
  now: number,
  ownHolds = 0,
): DiscountCodeState {
  if (!code.active) return { kind: "inactive" };

  if (code.validFrom !== undefined && now < code.validFrom) {
    return { kind: "scheduled", validFrom: code.validFrom };
  }

  if (code.validUntil !== undefined && now >= code.validUntil) {
    return { kind: "expired", validUntil: code.validUntil };
  }

  if (isDiscountCodeExhausted(code, ownHolds) && code.maxUses !== undefined) {
    return { kind: "exhausted", maxUses: code.maxUses };
  }

  return { kind: "active" };
}

/** Checks whether a Discount Code is enabled, within its validity window and below its cap after crediting releasable uses of this code. */
export function isDiscountCodeRedeemable(
  code: DiscountCodeCounters,
  now: number,
  ownHolds = 0,
): boolean {
  return deriveDiscountCodeState(code, now, ownHolds).kind === "active";
}

/** Shared messages for invalid date inputs and for an end that does not follow the start. */
export const VALIDITY_WINDOW_MESSAGES = {
  validFrom: "The validity window start must be a valid date and time",
  validUntil: "The validity window end must be a valid date and time",
  order: "The validity window must end after it starts",
} as const;

function isValidTimestamp(value: number): boolean {
  return Number.isFinite(value) && !Number.isNaN(new Date(value).getTime());
}

/** Validates optional epoch-millisecond bounds and reports a range ordering error on the end field. */
export function validityWindowError(
  validFrom: number | undefined,
  validUntil: number | undefined,
): { path: "validFrom" | "validUntil"; message: string } | null {
  if (validFrom !== undefined && !isValidTimestamp(validFrom)) {
    return { path: "validFrom", message: VALIDITY_WINDOW_MESSAGES.validFrom };
  }

  if (validUntil !== undefined && !isValidTimestamp(validUntil)) {
    return { path: "validUntil", message: VALIDITY_WINDOW_MESSAGES.validUntil };
  }

  if (validFrom !== undefined && validUntil !== undefined && validFrom >= validUntil) {
    return { path: "validUntil", message: VALIDITY_WINDOW_MESSAGES.order };
  }

  return null;
}

import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import type { Doc } from "@/convex/_generated/dataModel";
import { formatPrice } from "@/shared/money";

export const discountCodeTypeSchema = z.enum(["percent", "amount", "free"]);

export type DiscountCodeType = z.infer<typeof discountCodeTypeSchema>;

export const DISCOUNT_CODE_MIN_LENGTH = 8;

const GENERATED_DISCOUNT_CODE_LENGTH = 10;

const GENERATED_DISCOUNT_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateDiscountCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(GENERATED_DISCOUNT_CODE_LENGTH));

  return Array.from(
    bytes,
    (byte) => GENERATED_DISCOUNT_CODE_ALPHABET[byte % GENERATED_DISCOUNT_CODE_ALPHABET.length],
  ).join("");
}

export const DISCOUNT_CODE_PATTERN = /^[\w-]+$/;

const codeSchema = z
  .string()
  .trim()
  .min(1, "Code is required")
  .min(DISCOUNT_CODE_MIN_LENGTH, `Code must be at least ${DISCOUNT_CODE_MIN_LENGTH} characters`)
  .regex(DISCOUNT_CODE_PATTERN, "Code can only use letters, numbers, - and _")
  .transform((code) => code.toUpperCase());

export const MAX_USES_MESSAGE = "Max uses must be a whole number of at least 1";

export const maxUsesSchema = z.int(MAX_USES_MESSAGE).min(1, MAX_USES_MESSAGE);

export const DISCOUNT_VALUE_MESSAGE = "Discount value must be a whole number of 0 or more";

export const discountValueSchema = z.int(DISCOUNT_VALUE_MESSAGE).min(0, DISCOUNT_VALUE_MESSAGE);

export const createDiscountCodeArgs = z.object({
  eventId: zid("events"),
  code: codeSchema,
  type: discountCodeTypeSchema,
  value: discountValueSchema,
  maxUses: maxUsesSchema.optional(),
  validFrom: z.number().optional(),
  validUntil: z.number().optional(),
  active: z.boolean(),
});

export const updateDiscountCodeArgs = z.object({
  discountCodeId: zid("discountCodes"),
  code: codeSchema.optional(),
  type: discountCodeTypeSchema.optional(),
  value: discountValueSchema.optional(),
  maxUses: maxUsesSchema.nullable().optional(),
  validFrom: z.number().nullable().optional(),
  validUntil: z.number().nullable().optional(),
  active: z.boolean().optional(),
});

export function discountValueError(
  type: DiscountCodeType,
  value: number,
  ticketPriceCents: number,
): string | null {
  if (type === "free") {
    return value === 0 ? null : "Free tickets don't take a value; omit it or pass 0";
  }

  if (type === "percent") {
    return Number.isInteger(value) && value >= 1 && value <= 100
      ? null
      : "Enter a whole percent between 1 and 100";
  }

  return Number.isInteger(value) && value >= 1 && value <= ticketPriceCents
    ? null
    : `Amount must be between ${formatPrice(1)} and the ticket price`;
}

export type DiscountCodeCounters = Pick<
  Doc<"discountCodes">,
  "active" | "maxUses" | "usedCount" | "validFrom" | "validUntil"
>;

export type DiscountCodeState =
  | { kind: "inactive" }
  | { kind: "scheduled"; validFrom: number }
  | { kind: "active" }
  | { kind: "exhausted"; maxUses: number }
  | { kind: "expired"; validUntil: number };

export const DISCOUNT_CODE_REJECTED_MESSAGE = "This discount code is invalid or can't be used";

export function isDiscountCodeExhausted(
  code: Pick<DiscountCodeCounters, "maxUses" | "usedCount">,
  ownHolds = 0,
): boolean {
  return code.maxUses !== undefined && code.usedCount - ownHolds >= code.maxUses;
}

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

export function isDiscountCodeRedeemable(
  code: DiscountCodeCounters,
  now: number,
  ownHolds = 0,
): boolean {
  return deriveDiscountCodeState(code, now, ownHolds).kind === "active";
}

export const VALIDITY_WINDOW_MESSAGES = {
  validFrom: "The validity window start must be a valid date and time",
  validUntil: "The validity window end must be a valid date and time",
  order: "The validity window must end after it starts",
} as const;

function isValidTimestamp(value: number): boolean {
  return Number.isFinite(value) && !Number.isNaN(new Date(value).getTime());
}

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

import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import type { Doc } from "@/convex/_generated/dataModel";
import { formatPrice } from "@/shared/money";

export const discountCodeTypeSchema = z.enum(["percent", "amount", "free"]);

export type DiscountCodeType = z.infer<typeof discountCodeTypeSchema>;

const codeSchema = z
  .string()
  .trim()
  .min(1, "Code is required")
  .transform((code) => code.toUpperCase());

export const MAX_USES_MESSAGE = "Max uses must be a whole number of at least 1";

export const maxUsesSchema = z.int(MAX_USES_MESSAGE).min(1, MAX_USES_MESSAGE);

export const createDiscountCodeArgs = z.object({
  eventId: zid("events"),
  code: codeSchema,
  type: discountCodeTypeSchema,
  value: z.number(),
  maxUses: maxUsesSchema.optional(),
  validFrom: z.number().optional(),
  validUntil: z.number().optional(),
  active: z.boolean(),
});

export const updateDiscountCodeArgs = z.object({
  discountCodeId: zid("discountCodes"),
  code: codeSchema.optional(),
  type: discountCodeTypeSchema.optional(),
  value: z.number().optional(),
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
  if (type === "free") return null;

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

export const DISCOUNT_CODE_MESSAGES = {
  inactive: "Invalid or inactive discount code",
  scheduled: "This discount code is not yet open",
  expired: "This discount code has expired",
  exhausted: "This discount code has reached its usage limit",
} as const;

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

export type DiscountCodeRedemption =
  | { redeemable: true; state: { kind: "active" } }
  | {
      redeemable: false;
      state: Exclude<DiscountCodeState, { kind: "active" }>;
      message: string;
    };

export function canRedeemDiscountCode(
  code: DiscountCodeCounters,
  now: number,
  ownHolds = 0,
): DiscountCodeRedemption {
  const state = deriveDiscountCodeState(code, now, ownHolds);

  if (state.kind === "active") return { redeemable: true, state };

  return { redeemable: false, state, message: DISCOUNT_CODE_MESSAGES[state.kind] };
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

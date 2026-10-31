import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";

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
    : "Amount must be between $0.01 and the ticket price";
}

function isValidTimestamp(value: number): boolean {
  return Number.isFinite(value) && !Number.isNaN(new Date(value).getTime());
}

export function validityWindowError(
  validFrom: number | undefined,
  validUntil: number | undefined,
): { path: "validFrom" | "validUntil"; message: string } | null {
  if (validFrom !== undefined && !isValidTimestamp(validFrom)) {
    return {
      path: "validFrom",
      message: "The validity window start must be a valid date and time",
    };
  }

  if (validUntil !== undefined && !isValidTimestamp(validUntil)) {
    return { path: "validUntil", message: "The validity window end must be a valid date and time" };
  }

  if (validFrom !== undefined && validUntil !== undefined && validFrom >= validUntil) {
    return { path: "validUntil", message: "The validity window must end after it starts" };
  }

  return null;
}

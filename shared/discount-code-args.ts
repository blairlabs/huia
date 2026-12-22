import { Schema, SchemaTransformation } from "effect";
import { convexIdSchema } from "@/shared/convex-id";
import {
  DISCOUNT_CODE_MIN_LENGTH,
  DISCOUNT_CODE_PATTERN,
  DISCOUNT_CODE_TYPES,
  DISCOUNT_VALUE_MESSAGE,
  MAX_USES_MESSAGE,
} from "@/shared/discount-codes";

/** Validates the stored Discount Code kind independently of its value. */
export const discountCodeTypeSchema = Schema.Literals(DISCOUNT_CODE_TYPES);

const untrimmedCodeSchema = Schema.String.check(
  Schema.makeFilter(() => true, {
    toJsonSchema: () => ({
      minLength: DISCOUNT_CODE_MIN_LENGTH,
      pattern: DISCOUNT_CODE_PATTERN.source,
    }),
  }),
);

/** Trims a Discount Code, checks its length and characters, then uppercases it. Its JSON Schema states the limits that apply after trimming. */
export const discountCodeSchema = untrimmedCodeSchema.pipe(
  Schema.decodeTo(
    Schema.Trim.check(
      Schema.isNonEmpty({ message: "Code is required" }),
      Schema.isMinLength(DISCOUNT_CODE_MIN_LENGTH, {
        message: `Code must be at least ${DISCOUNT_CODE_MIN_LENGTH} characters`,
      }),
      Schema.isPattern(DISCOUNT_CODE_PATTERN, {
        message: "Code can only use letters, numbers, - and _",
      }),
    ),
  ),
  Schema.decodeTo(Schema.String, SchemaTransformation.toUpperCase()),
);

function wholeNumberSchema(minimum: number, message: string) {
  return Schema.Number.annotate({ message }).check(
    Schema.isInt({ message }).abort(),
    Schema.isGreaterThanOrEqualTo(minimum, { message }),
  );
}

/** Validates a positive whole-number use cap, not the absence of one. */
export const maxUsesSchema = wholeNumberSchema(1, MAX_USES_MESSAGE);

const discountValueSchema = wholeNumberSchema(0, DISCOUNT_VALUE_MESSAGE);

/** Normalises new Discount Code arguments; the mutation checks the value against its kind and validates date order. */
export const createDiscountCodeArgs = Schema.Struct({
  eventId: convexIdSchema("events"),
  code: discountCodeSchema,
  type: discountCodeTypeSchema,
  value: discountValueSchema,
  maxUses: Schema.optionalKey(maxUsesSchema),
  validFrom: Schema.optionalKey(Schema.Finite),
  validUntil: Schema.optionalKey(Schema.Finite),
  active: Schema.Boolean,
});

/** Validates a Discount Code patch where null clears a use cap or validity bound and omission preserves it. */
export const updateDiscountCodeArgs = Schema.Struct({
  discountCodeId: convexIdSchema("discountCodes"),
  code: Schema.optionalKey(discountCodeSchema),
  type: Schema.optionalKey(discountCodeTypeSchema),
  value: Schema.optionalKey(discountValueSchema),
  maxUses: Schema.optionalKey(Schema.NullOr(maxUsesSchema).annotate({ message: MAX_USES_MESSAGE })),
  validFrom: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  validUntil: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  active: Schema.optionalKey(Schema.Boolean),
});

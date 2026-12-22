import { Effect, Option, Result, Schema, SchemaGetter, SchemaIssue } from "effect";
import type { StandardSchemaV1 } from "effect/StandardSchema";
import { priceToInput } from "@/shared/money";
import { NUMBER_INPUT_MESSAGES, parseCents, parseWholeNumber } from "@/shared/numeric-input";
import type { ParsedNumber } from "@/shared/numeric-input";
import type { createDiscountCodeArgs } from "@/shared/discount-code-args";
import {
  discountCodeSchema,
  discountCodeTypeSchema,
  maxUsesSchema,
} from "@/shared/discount-code-args";
import {
  discountValueError,
  MAX_USES_MESSAGE,
  VALIDITY_WINDOW_MESSAGES,
  validityWindowError,
} from "@/shared/discount-codes";
import type { DiscountCodeType } from "@/shared/discount-codes";
import type { DiscountCode } from "@/features/discount-codes/discount-code-types";
import {
  timestampFromInput,
  timestampToInput,
} from "@/features/discount-codes/discount-code-window";

const formValuesSchema = Schema.Struct({
  code: Schema.String,
  type: discountCodeTypeSchema,
  value: Schema.String,
  maxUses: Schema.String,
  validFrom: Schema.String,
  validUntil: Schema.String,
  active: Schema.Boolean,
});

/** Raw form values accepted by the Discount Code form schema before parsing. */
export type DiscountCodeFormValues = typeof formValuesSchema.Type;

type DiscountCodeDraft = Omit<typeof createDiscountCodeArgs.Type, "eventId">;

function valueToInput(code?: DiscountCode): string {
  if (!code || code.type === "free") return "";

  return code.type === "percent" ? String(code.value) : priceToInput(code.value);
}

function parseDiscountValue(type: DiscountCodeType, input: string): ParsedNumber {
  if (type === "free") return { ok: true, value: 0 };

  return type === "percent" ? parseWholeNumber(input) : parseCents(input);
}

/** Builds the form's initial values from an existing Discount Code, defaulting to a new percentage code when none is given. */
export function formStateForCode(code?: DiscountCode): DiscountCodeFormValues {
  return {
    code: code?.code ?? "",
    type: code?.type ?? "percent",
    value: valueToInput(code),
    maxUses: code?.maxUses ? String(code.maxUses) : "",
    validFrom: timestampToInput(code?.validFrom),
    validUntil: timestampToInput(code?.validUntil),
    active: code?.active ?? true,
  };
}

const isFormValues = Schema.is(formValuesSchema);

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1();

function optionalNumberInput(
  number: Schema.Codec<number>,
  parse: (input: string) => number | undefined,
  message: string,
) {
  return Schema.String.pipe(
    Schema.decodeTo(Schema.optionalKey(number), {
      decode: SchemaGetter.transformOptionalEffect((input) => {
        const text = Option.getOrElse(input, () => "");

        if (text.trim() === "") return Effect.succeedNone;

        const value = parse(text);

        return value === undefined
          ? Effect.fail(new SchemaIssue.InvalidValue({ message }, text))
          : Effect.succeedSome(value);
      }),
      encode: SchemaGetter.forbiddenEncoding,
    }),
  );
}

function wholeNumberFromInput(input: string): number | undefined {
  const parsed = parseWholeNumber(input);

  return parsed.ok ? parsed.value : undefined;
}

function crossFieldIssues(
  form: DiscountCodeFormValues,
  ticketPriceCents: number,
  code?: DiscountCode,
): StandardSchemaV1.Issue[] {
  const maxUses = wholeNumberFromInput(form.maxUses);
  const validFrom = timestampFromInput(form.validFrom, code?.validFrom);
  const validUntil = timestampFromInput(form.validUntil, code?.validUntil);

  const hasUnreadableInput =
    (maxUses === undefined && form.maxUses.trim() !== "") ||
    (validFrom === undefined && form.validFrom.trim() !== "") ||
    (validUntil === undefined && form.validUntil.trim() !== "");

  if (hasUnreadableInput) return [];

  const window = validityWindowError(validFrom, validUntil);
  const value = parseDiscountValue(form.type, form.value);

  const valueError = value.ok
    ? discountValueError(form.type, value.value, ticketPriceCents)
    : NUMBER_INPUT_MESSAGES[value.reason];

  return [
    ...(window ? [{ path: [window.path], message: window.message }] : []),
    ...(valueError ? [{ path: ["value"], message: valueError }] : []),
  ];
}

/** Builds the schema that parses Discount Code form input into mutation fields, validating value bounds against the Event's ticket price and the validity window's order while preserving untouched timestamps from the original code. */
export function discountCodeFormSchema(
  ticketPriceCents: number,
  code?: DiscountCode,
): StandardSchemaV1<DiscountCodeFormValues, DiscountCodeDraft> {
  const decodeFields = Schema.decodeUnknownResult(
    Schema.Struct({
      ...formValuesSchema.fields,
      code: discountCodeSchema,
      maxUses: optionalNumberInput(maxUsesSchema, wholeNumberFromInput, MAX_USES_MESSAGE),
      validFrom: optionalNumberInput(
        Schema.Finite,
        (input) => timestampFromInput(input, code?.validFrom),
        VALIDITY_WINDOW_MESSAGES.validFrom,
      ),
      validUntil: optionalNumberInput(
        Schema.Finite,
        (input) => timestampFromInput(input, code?.validUntil),
        VALIDITY_WINDOW_MESSAGES.validUntil,
      ),
    }),
    { errors: "all" },
  );

  return {
    "~standard": {
      version: 1,
      vendor: "huia",
      validate(values) {
        const fields = decodeFields(values);

        const issues = [
          ...(Result.isFailure(fields) ? formatIssue(fields.failure.issue).issues : []),
          ...(isFormValues(values) ? crossFieldIssues(values, ticketPriceCents, code) : []),
        ];

        if (Result.isFailure(fields) || issues.length > 0) return { issues };

        const { value, ...draft } = fields.success;
        const parsed = parseDiscountValue(draft.type, value);

        return parsed.ok
          ? { value: { ...draft, value: parsed.value } }
          : { issues: [{ path: ["value"], message: NUMBER_INPUT_MESSAGES[parsed.reason] }] };
      },
    },
  };
}

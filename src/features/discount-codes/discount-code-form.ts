import { Effect, Option, Result, Schema, SchemaGetter, SchemaIssue, Struct } from "effect";
import { priceToInput } from "@/shared/money";
import { NUMBER_INPUT_MESSAGES, parseCents, parseWholeNumber } from "@/shared/numeric-input";
import type { ParsedNumber } from "@/shared/numeric-input";
import {
  createDiscountCodeArgs,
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
import { shouldNeverHappen } from "@/shared/defects";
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

const discountCodeDraftSchema = createDiscountCodeArgs.mapFields(Struct.omit(["eventId"]));

const decodeCode = Schema.decodeResult(discountCodeSchema, { errors: "all" });

const decodeMaxUses = Schema.decodeResult(Schema.UndefinedOr(maxUsesSchema));

function failedDecodeIssues<Value>(
  path: readonly string[],
  decoded: Result.Result<Value, Schema.SchemaError>,
): Schema.FilterIssue[] {
  return Result.isFailure(decoded) ? [{ path, issue: decoded.failure.issue }] : [];
}

function optionalNumberInput(parse: (input: string) => number | undefined, message: string) {
  return Schema.String.pipe(
    Schema.decodeTo(Schema.optionalKey(Schema.Number), {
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

const maxUsesInput = optionalNumberInput((input) => {
  const parsed = parseWholeNumber(input);

  return parsed.ok ? parsed.value : undefined;
}, MAX_USES_MESSAGE);

/** Builds the schema that parses Discount Code form input into mutation fields, validating value bounds against the Event's ticket price and the validity window's order while preserving untouched timestamps from the original code. */
export function discountCodeFormSchema(ticketPriceCents: number, code?: DiscountCode) {
  const parsedInputsSchema = Schema.Struct({
    ...formValuesSchema.fields,
    maxUses: maxUsesInput,
    validFrom: optionalNumberInput(
      (input) => timestampFromInput(input, code?.validFrom),
      VALIDITY_WINDOW_MESSAGES.validFrom,
    ),
    validUntil: optionalNumberInput(
      (input) => timestampFromInput(input, code?.validUntil),
      VALIDITY_WINDOW_MESSAGES.validUntil,
    ),
  }).check(
    Schema.makeFilter(({ maxUses }) => failedDecodeIssues(["maxUses"], decodeMaxUses(maxUses))),
    Schema.makeFilter(({ validFrom, validUntil }) => {
      const window = validityWindowError(validFrom, validUntil);

      return window ? { path: [window.path], issue: window.message } : undefined;
    }),
    Schema.makeFilter(({ type, value }) => {
      const parsed = parseDiscountValue(type, value);

      const message = parsed.ok
        ? discountValueError(type, parsed.value, ticketPriceCents)
        : NUMBER_INPUT_MESSAGES[parsed.reason];

      return message ? { path: ["value"], issue: message } : undefined;
    }),
  );

  const decodeParsedInputs = Schema.decodeResult(parsedInputsSchema, { errors: "all" });

  return Schema.toStandardSchemaV1(
    formValuesSchema
      .check(
        Schema.makeFilter((form) => [
          ...failedDecodeIssues(["code"], decodeCode(form.code)),
          ...failedDecodeIssues([], decodeParsedInputs(form)),
        ]),
      )
      .pipe(
        Schema.decodeTo(parsedInputsSchema),
        Schema.decodeTo(discountCodeDraftSchema, {
          decode: SchemaGetter.transform(({ value, ...form }) => {
            const parsed = parseDiscountValue(form.type, value);

            return {
              ...form,
              value: parsed.ok
                ? parsed.value
                : shouldNeverHappen("Discount value failed to parse after passing its check"),
            };
          }),
          encode: SchemaGetter.forbiddenEncoding,
        }),
      ),
  );
}

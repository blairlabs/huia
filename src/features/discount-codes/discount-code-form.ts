import { z } from "zod";
import { priceToInput } from "@/shared/money";
import { NUMBER_INPUT_MESSAGES, parseCents, parseWholeNumber } from "@/shared/numeric-input";
import type { ParsedNumber } from "@/shared/numeric-input";
import {
  createDiscountCodeArgs,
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

const fields = createDiscountCodeArgs.shape;

/** Raw form values accepted by the Discount Code form schema before parsing. */
export type DiscountCodeFormValues = z.input<ReturnType<typeof discountCodeFormSchema>>;

function valueToInput(code?: DiscountCode): string {
  if (!code || code.type === "free") return "";

  return code.type === "percent" ? String(code.value) : priceToInput(code.value);
}

function parseDiscountValue(type: DiscountCodeType, input: string): ParsedNumber {
  if (type === "free") return { ok: true, value: 0 };

  return type === "percent" ? parseWholeNumber(input) : parseCents(input);
}

/** Builds the form's initial values from an existing Discount Code, showing its validity window in the Organisation's `timeZone` and defaulting to a new percentage code when none is given. */
export function formStateForCode(timeZone: string, code?: DiscountCode): DiscountCodeFormValues {
  return {
    code: code?.code ?? "",
    type: code?.type ?? "percent",
    value: valueToInput(code),
    maxUses: code?.maxUses ? String(code.maxUses) : "",
    validFrom: timestampToInput(code?.validFrom, timeZone),
    validUntil: timestampToInput(code?.validUntil, timeZone),
    active: code?.active ?? true,
  };
}

const optionalWholeNumberInput = z
  .string()
  .trim()
  .transform((input, ctx) => {
    if (input === "") return undefined;

    const parsed = parseWholeNumber(input);

    if (parsed.ok) return parsed.value;

    ctx.addIssue({ code: "custom", message: MAX_USES_MESSAGE });

    return z.NEVER;
  });

function dateTimeInput(message: string, timeZone: string, original: number | undefined) {
  return z.string().transform((input, ctx) => {
    const timestamp = timestampFromInput(input, timeZone, original);

    if (input.trim() && timestamp === undefined) ctx.addIssue({ code: "custom", message });

    return timestamp;
  });
}

/** Builds the schema that parses Discount Code form input into mutation fields, reading the validity window in the Organisation's `timeZone`, validating value bounds against the Event's ticket price and the validity window's order while preserving untouched timestamps from the original code. */
export function discountCodeFormSchema(
  ticketPriceCents: number,
  timeZone: string,
  code?: DiscountCode,
) {
  return z
    .object({
      code: fields.code,
      type: fields.type,
      value: z.string().trim(),
      maxUses: optionalWholeNumberInput.pipe(fields.maxUses),
      validFrom: dateTimeInput(VALIDITY_WINDOW_MESSAGES.validFrom, timeZone, code?.validFrom).pipe(
        fields.validFrom,
      ),
      validUntil: dateTimeInput(
        VALIDITY_WINDOW_MESSAGES.validUntil,
        timeZone,
        code?.validUntil,
      ).pipe(fields.validUntil),
      active: fields.active,
    })
    .superRefine((form, ctx) => {
      const window = validityWindowError(form.validFrom, form.validUntil);

      if (window) ctx.addIssue({ code: "custom", message: window.message, path: [window.path] });

      const value = parseDiscountValue(form.type, form.value);

      const valueError = value.ok
        ? discountValueError(form.type, value.value, ticketPriceCents)
        : NUMBER_INPUT_MESSAGES[value.reason];

      if (valueError) ctx.addIssue({ code: "custom", message: valueError, path: ["value"] });
    })
    .transform(({ value, ...form }, ctx) => {
      const parsed = parseDiscountValue(form.type, value);

      if (parsed.ok) return { ...form, value: parsed.value };

      ctx.addIssue({
        code: "custom",
        message: NUMBER_INPUT_MESSAGES[parsed.reason],
        path: ["value"],
      });

      return z.NEVER;
    });
}

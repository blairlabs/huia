import { z } from "zod";
import { priceToInput } from "@/shared/money";
import {
  NUMBER_INPUT_MESSAGES,
  parseCents,
  parseWholeNumber,
  type ParsedNumber,
} from "@/shared/numeric-input";
import {
  createDiscountCodeArgs,
  discountValueError,
  MAX_USES_MESSAGE,
  VALIDITY_WINDOW_MESSAGES,
  validityWindowError,
  type DiscountCodeType,
} from "@/shared/discount-codes";
import type { DiscountCode } from "@/features/discount-codes/discount-code-types";
import {
  timestampFromInput,
  timestampToInput,
} from "@/features/discount-codes/discount-code-window";

const fields = createDiscountCodeArgs.shape;

export type DiscountCodeFormValues = z.input<ReturnType<typeof discountCodeFormSchema>>;

function valueToInput(code?: DiscountCode): string {
  if (!code || code.type === "free") return "";

  return code.type === "percent" ? String(code.value) : priceToInput(code.value);
}

function parseDiscountValue(type: DiscountCodeType, input: string): ParsedNumber {
  if (type === "free") return { ok: true, value: 0 };

  return type === "percent" ? parseWholeNumber(input) : parseCents(input);
}

function storedOrStrictCodeField(storedCode: string | undefined) {
  if (storedCode === undefined) return fields.code;

  return z
    .string()
    .trim()
    .transform((input, ctx) => {
      if (input.toUpperCase() === storedCode.toUpperCase()) return storedCode;

      const parsed = fields.code.safeParse(input);

      if (parsed.success) return parsed.data;

      for (const issue of parsed.error.issues) {
        ctx.addIssue({ code: "custom", message: issue.message });
      }

      return z.NEVER;
    });
}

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

function dateTimeInput(message: string, original: number | undefined) {
  return z.string().transform((input, ctx) => {
    const timestamp = timestampFromInput(input, original);

    if (input.trim() && timestamp === undefined) ctx.addIssue({ code: "custom", message });

    return timestamp;
  });
}

export function discountCodeFormSchema(ticketPriceCents: number, code?: DiscountCode) {
  return z
    .object({
      code: storedOrStrictCodeField(code?.code),
      type: fields.type,
      value: z.string().trim(),
      maxUses: optionalWholeNumberInput.pipe(fields.maxUses),
      validFrom: dateTimeInput(VALIDITY_WINDOW_MESSAGES.validFrom, code?.validFrom).pipe(
        fields.validFrom,
      ),
      validUntil: dateTimeInput(VALIDITY_WINDOW_MESSAGES.validUntil, code?.validUntil).pipe(
        fields.validUntil,
      ),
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

import { z } from "zod";
import { priceFromInput, priceToInput } from "@/shared/money";
import {
  createDiscountCodeArgs,
  discountValueError,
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

export type DiscountCodeFormValues = {
  code: string;
  type: DiscountCodeType;
  value: string;
  maxUses: string;
  validFrom: string;
  validUntil: string;
  active: boolean;
};

function valueToInput(code?: DiscountCode): string {
  if (!code || code.type === "free") return "";

  return code.type === "percent" ? String(code.value) : priceToInput(code.value);
}

function valueFromInput(type: DiscountCodeType, input: string): number {
  if (type === "free") return 0;

  return type === "percent" ? Number(input) : priceFromInput(input);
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
  .transform((input) => (input === "" ? undefined : Number(input)));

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
      code: fields.code,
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

      if (form.type !== "free" && form.value === "") {
        ctx.addIssue({ code: "custom", message: "Value is required", path: ["value"] });

        return;
      }

      const valueError = discountValueError(
        form.type,
        valueFromInput(form.type, form.value),
        ticketPriceCents,
      );

      if (valueError) ctx.addIssue({ code: "custom", message: valueError, path: ["value"] });
    })
    .transform(({ value, ...form }) => ({ ...form, value: valueFromInput(form.type, value) }));
}

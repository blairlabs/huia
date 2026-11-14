import { priceToCents } from "@/shared/money";

export type NumberInputError = "empty" | "not-a-number" | "negative" | "not-whole";

export type ParsedNumber = { ok: true; value: number } | { ok: false; reason: NumberInputError };

export const NUMBER_INPUT_MESSAGES: Record<NumberInputError, string> = {
  empty: "Value is required",
  "not-a-number": "Enter a number",
  negative: "Enter a number of 0 or more",
  "not-whole": "Enter a whole number",
};

const PLAIN_DECIMAL = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/u;

function failed(reason: NumberInputError): ParsedNumber {
  return { ok: false, reason };
}

export function parseDecimal(input: string): ParsedNumber {
  const text = input.trim();

  if (text === "") return failed("empty");

  if (!PLAIN_DECIMAL.test(text)) return failed("not-a-number");

  if (text.startsWith("-")) return failed("negative");

  const value = Number(text);

  return Number.isFinite(value) ? { ok: true, value } : failed("not-a-number");
}

export function parseWholeNumber(input: string): ParsedNumber {
  const parsed = parseDecimal(input);

  if (!parsed.ok) return parsed;

  return Number.isInteger(parsed.value) ? parsed : failed("not-whole");
}

export function parseCents(input: string): ParsedNumber {
  const parsed = parseDecimal(input);

  if (!parsed.ok) return parsed;

  return { ok: true, value: priceToCents(parsed.value) };
}

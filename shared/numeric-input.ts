import { priceToCents } from "@/shared/money";

/** Field validation reasons that distinguish missing or malformed input from negative or fractional values. */
export type NumberInputError = "empty" | "not-a-number" | "negative" | "not-whole";

/** A form parse result whose successful value uses the units of the chosen parser. */
export type ParsedNumber = { ok: true; value: number } | { ok: false; reason: NumberInputError };

/** Default field messages keyed by parse failure reason for forms without a more specific message. */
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

/** Parse finite plain-decimal text after trimming, rejecting exponent notation and any leading minus, including negative zero. */
export function parseDecimal(input: string): ParsedNumber {
  const text = input.trim();

  if (text === "") return failed("empty");

  if (!PLAIN_DECIMAL.test(text)) return failed("not-a-number");

  if (text.startsWith("-")) return failed("negative");

  const value = Number(text);

  return Number.isFinite(value) ? { ok: true, value } : failed("not-a-number");
}

/** Apply the decimal input rules and require the resulting JavaScript number to be an integer. */
export function parseWholeNumber(input: string): ParsedNumber {
  const parsed = parseDecimal(input);

  if (!parsed.ok) return parsed;

  return Number.isInteger(parsed.value) ? parsed : failed("not-whole");
}

/** Parse a non-negative dollar amount and round the parsed number times 100 with `Math.round`. */
export function parseCents(input: string): ParsedNumber {
  const parsed = parseDecimal(input);

  if (!parsed.ok) return parsed;

  return { ok: true, value: priceToCents(parsed.value) };
}

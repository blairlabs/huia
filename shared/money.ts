import { APP_LOCALE } from "@/shared/locale";

/** ISO code for NZD display, feeds and exports. */
export const CURRENCY_CODE = "NZD";

/** Currency formatting options for numeric inputs whose values are in dollars, not cents. */
export const NZD_INPUT_FORMAT: Intl.NumberFormatOptions = {
  style: "currency",
  currency: CURRENCY_CODE,
};

const nzdFormat = new Intl.NumberFormat(APP_LOCALE, NZD_INPUT_FORMAT);

/** Formats cents as currency in the app locale, including a currency amount for zero. */
export function formatPrice(cents: number): string {
  return nzdFormat.format(centsToPrice(cents));
}

/** Formats a ticket price in cents, displaying non-positive prices as Free. */
export function formatTicketPrice(cents: number): string {
  return cents > 0 ? formatPrice(cents) : "Free";
}

/** Converts cents to a numeric dollar amount for display or export. */
export function centsToPrice(cents: number): number {
  return cents / 100;
}

/** Converts cents to unlocalised dollar text with two decimal places, leaving non-positive amounts blank. */
export function priceToInput(cents: number): string {
  if (cents <= 0) return "";

  return centsToPrice(cents).toFixed(2);
}

/** Multiplies the numeric dollar amount by 100 and applies `Math.round`. */
export function priceToCents(dollars: number): number {
  return Math.round(dollars * 100);
}

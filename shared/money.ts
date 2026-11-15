import { APP_LOCALE } from "@/shared/locale";

export const CURRENCY_CODE = "NZD";

export const NZD_INPUT_FORMAT: Intl.NumberFormatOptions = {
  style: "currency",
  currency: CURRENCY_CODE,
};

const nzdFormat = new Intl.NumberFormat(APP_LOCALE, NZD_INPUT_FORMAT);

export function formatPrice(cents: number): string {
  return nzdFormat.format(centsToPrice(cents));
}

export function formatTicketPrice(cents: number): string {
  return cents > 0 ? formatPrice(cents) : "Free";
}

export function centsToPrice(cents: number): number {
  return cents / 100;
}

export function priceToInput(cents: number): string {
  if (cents <= 0) return "";

  return centsToPrice(cents).toFixed(2);
}

export function priceToCents(dollars: number): number {
  return Math.round(dollars * 100);
}

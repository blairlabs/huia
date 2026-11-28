import {
  AsYouType,
  getCountries,
  getCountryCallingCode,
  isSupportedCountry,
  parsePhoneNumberFromString,
  validatePhoneNumberLength,
  type CountryCode,
} from "libphonenumber-js";
import { APP_LOCALE } from "@/shared/locale";

export const FALLBACK_PHONE_COUNTRY = "NZ";

export type PhoneAnswerInput = { country: string; text: string };

export type PhoneAnswer = { country: string; e164: string };

export type PhoneCountry = { code: string; name: string; dialCode: string; flag: string };

const regionNames = new Intl.DisplayNames([APP_LOCALE], { type: "region" });

const countryNames = new Intl.Collator(APP_LOCALE);

export function phoneCountryName(code: string): string {
  return regionNames.of(code) ?? code;
}

function regionalIndicator(char: string): string {
  return String.fromCodePoint(0x1_f1_e6 + char.charCodeAt(0) - "A".charCodeAt(0));
}

function phoneCountryFlag(code: string): string {
  return code.replaceAll(/[A-Z]/gu, regionalIndicator);
}

let countries: readonly PhoneCountry[] | undefined;

export function phoneCountries(): readonly PhoneCountry[] {
  countries ??= getCountries()
    .map((code) => ({
      code,
      name: phoneCountryName(code),
      dialCode: `+${getCountryCallingCode(code)}`,
      flag: phoneCountryFlag(code),
    }))
    .toSorted((left, right) => countryNames.compare(left.name, right.name));

  return countries;
}

export function isPhoneCountry(code: string): code is CountryCode {
  return isSupportedCountry(code);
}

function regionFromLocale(locale: string): string | undefined {
  try {
    return new Intl.Locale(locale).maximize().region;
  } catch {
    return undefined;
  }
}

export function phoneCountryForLocale(locale: string | undefined): string {
  const region = locale ? regionFromLocale(locale) : undefined;

  return region && isSupportedCountry(region) ? region : FALLBACK_PHONE_COUNTRY;
}

export function viewerPhoneCountry(): string {
  const locale = typeof navigator === "undefined" ? undefined : navigator.language;

  return phoneCountryForLocale(locale ?? APP_LOCALE);
}

export function isPhoneAnswerInput(value: unknown): value is PhoneAnswerInput {
  return (
    typeof value === "object" &&
    value !== null &&
    "country" in value &&
    "text" in value &&
    typeof value.country === "string" &&
    typeof value.text === "string"
  );
}

export function isPhoneAnswer(value: unknown): value is PhoneAnswer {
  return (
    typeof value === "object" &&
    value !== null &&
    "country" in value &&
    "e164" in value &&
    typeof value.country === "string" &&
    typeof value.e164 === "string"
  );
}

export function phoneAnswerError(
  label: string,
  value: PhoneAnswerInput | PhoneAnswer,
): string | null {
  const text = phoneAnswerText(value);

  if (!text) return null;

  if (!isPhoneCountry(value.country)) return `${label} needs a supported country`;

  const country = phoneCountryName(value.country);
  const parsed = parsePhoneNumberFromString(text, value.country);

  if (parsed?.isValid()) return null;

  const length = validatePhoneNumberLength(text, value.country);

  if (length === "TOO_SHORT") return `${label} is too short for ${country}`;

  if (length === "TOO_LONG") return `${label} is too long for ${country}`;

  return `${label} must be a valid ${country} phone number`;
}

export function storedPhoneAnswer(value: PhoneAnswerInput | PhoneAnswer): PhoneAnswer | null {
  const text = phoneAnswerText(value);

  if (!text || !isPhoneCountry(value.country)) return null;

  const parsed = parsePhoneNumberFromString(text, value.country);

  if (!parsed || !parsed.isValid()) return null;

  return { country: parsed.country ?? value.country, e164: parsed.number };
}

export function phoneAnswerText(value: PhoneAnswerInput | PhoneAnswer): string {
  if ("e164" in value) return value.e164;

  return value.text.trim().replace(/^['’]/u, "").trim();
}

export function phoneInputFromStored(value: PhoneAnswer): PhoneAnswerInput {
  const parsed = parsePhoneNumberFromString(value.e164);

  return { country: value.country, text: parsed?.formatNational() ?? value.e164 };
}

export function phoneAnswerDisplay(value: PhoneAnswer): string {
  return parsePhoneNumberFromString(value.e164)?.formatInternational() ?? value.e164;
}

export function phoneAnswerSearchText(value: PhoneAnswer): string {
  const parsed = parsePhoneNumberFromString(value.e164);

  if (!parsed) return value.e164;

  const national = parsed.formatNational();

  return [
    parsed.number.slice(1),
    national,
    parsed.nationalNumber,
    national.replaceAll(/\D/gu, ""),
  ].join(" ");
}

export function phoneCountryFromInternational(text: string): string | undefined {
  if (!text.trim().startsWith("+")) return undefined;

  return parsePhoneNumberFromString(text.trim())?.country;
}

export function replacePhoneCountry(value: PhoneAnswerInput, country: string): PhoneAnswerInput {
  const parsed = parsePhoneNumberFromString(value.text);

  return { country, text: formatPhoneInput(parsed?.nationalNumber ?? value.text, country) };
}

export function formatPhoneInput(text: string, country: string): string {
  return new AsYouType(isPhoneCountry(country) ? country : undefined).input(text);
}

export function replacePhoneInput(value: PhoneAnswerInput, text: string): PhoneAnswerInput {
  const internationalCountry = phoneCountryFromInternational(text);

  if (internationalCountry)
    return { country: internationalCountry, text: formatPhoneInput(text, internationalCountry) };

  return { country: value.country, text: formatPhoneInput(text, value.country) };
}

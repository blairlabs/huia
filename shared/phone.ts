import {
  AsYouType,
  getCountries,
  getCountryCallingCode,
  isSupportedCountry,
  parsePhoneNumberFromString,
  validatePhoneNumberLength,
} from "libphonenumber-js";
import type { CountryCode } from "libphonenumber-js";
import { APP_LOCALE } from "@/shared/locale";

/** Default country when no supported Organisation or input country is available. */
export const FALLBACK_COUNTRY = "NZ";

/** Unvalidated phone field text with the selected country for interpreting national numbers. */
export type PhoneAnswerInput = { country: string; text: string };

/** Stored E.164 number with the parsed country, or the selected country if none can be inferred. */
export type PhoneAnswer = { country: string; e164: string };

/** Country picker option with a localised name, flag, and dialling code including `+`. */
export type PhoneCountry = { code: string; name: string; dialCode: string; flag: string };

const regionNames = new Intl.DisplayNames([APP_LOCALE], { type: "region" });

const countryNames = new Intl.Collator(APP_LOCALE);

/** Returns the localised name of a supported phone country, or the code if no name is available. */
export function phoneCountryName(code: CountryCode): string {
  return regionNames.of(code) ?? code;
}

function regionalIndicator(char: string): string {
  return String.fromCodePoint(0x1_f1_e6 + char.charCodeAt(0) - "A".charCodeAt(0));
}

function phoneCountryFlag(code: string): string {
  return code.replaceAll(/[A-Z]/gu, regionalIndicator);
}

let countries: readonly PhoneCountry[] | undefined;

/** Returns the cached picker options for supported countries, sorted by localised name. */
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

/** Checks whether the phone parser supports a country code as supplied. */
export function isPhoneCountry(code: string): code is CountryCode {
  return isSupportedCountry(code);
}

/** Keeps a supported country code and substitutes the app default for a missing or unsupported one. */
export function countryOrDefault(code: string | undefined): string {
  return code && isPhoneCountry(code) ? code : FALLBACK_COUNTRY;
}

/** Resolves the Organisation's country for national phone input, not the browser's locale. */
export function orgCountry(org: { country?: string }): string {
  return countryOrDefault(org.country);
}

/** Checks the editable answer shape without validating the country or phone text. */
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

/** Checks the stored answer shape without validating the country or the E.164 value. */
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

/** Leaves blanks to required-field validation; checks selected country and number validity and rejects extensions. */
export function phoneAnswerError(
  label: string,
  value: PhoneAnswerInput | PhoneAnswer,
): string | null {
  const text = phoneAnswerText(value);

  if (!text) return null;

  if (!isPhoneCountry(value.country)) return `${label} needs a supported country`;

  const country = phoneCountryName(value.country);

  const parsed = parsePhoneNumberFromString(text, {
    defaultCountry: value.country,
    extract: false,
  });

  if (parsed?.ext) return `${label} can't include an extension`;

  if (parsed?.isValid()) return null;

  const length = validatePhoneNumberLength(text, value.country);

  if (length === "TOO_SHORT") return `${label} is too short for ${country}`;

  if (length === "TOO_LONG") return `${label} is too long for ${country}`;

  return `${label} must be a valid ${country} phone number`;
}

/** Normalises to E.164 with a supported selected country, or returns `null` for blank or invalid input. */
export function storedPhoneAnswer(value: PhoneAnswerInput | PhoneAnswer): PhoneAnswer | null {
  const text = phoneAnswerText(value);

  if (!text || !isPhoneCountry(value.country)) return null;

  const parsed = parsePhoneNumberFromString(text, {
    defaultCountry: value.country,
    extract: false,
  });

  if (!parsed || parsed.ext || !parsed.isValid()) return null;

  return { country: parsed.country ?? value.country, e164: parsed.number };
}

/** Keeps stored E.164 text intact; trims editable text and strips a leading spreadsheet apostrophe. */
export function phoneAnswerText(value: PhoneAnswerInput | PhoneAnswer): string {
  if ("e164" in value) return value.e164;

  return value.text.trim().replace(/^['’]/u, "").trim();
}

/** Reopens a stored answer in national format only when the parsed country matches the stored country. */
export function phoneInputFromStored(value: PhoneAnswer): PhoneAnswerInput {
  const parsed = parsePhoneNumberFromString(value.e164);

  if (!parsed) return { country: value.country, text: value.e164 };

  return {
    country: value.country,
    text: parsed.country === value.country ? parsed.formatNational() : parsed.formatInternational(),
  };
}

/** Displays the international format, falling back to the stored text if parsing fails. */
export function phoneAnswerDisplay(value: PhoneAnswer): string {
  return parsePhoneNumberFromString(value.e164)?.formatInternational() ?? value.e164;
}

/** Builds search text from international digits and national forms with and without formatting. */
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

/** Infers the country only from input beginning with `+` after trimming. */
export function phoneCountryFromInternational(text: string): string | undefined {
  if (!text.trim().startsWith("+")) return undefined;

  return parsePhoneNumberFromString(text.trim())?.country;
}

/** Formats for the new country, extracting national digits only if the text parses without a default country. */
export function replacePhoneCountry(value: PhoneAnswerInput, country: string): PhoneAnswerInput {
  const parsed = parsePhoneNumberFromString(value.text);

  return { country, text: formatPhoneInput(parsed?.nationalNumber ?? value.text, country) };
}

const phoneNumberCharacters = /^[+().\s\p{Nd}\p{Pd}]*$/u;

/** Formats partial numbers but preserves trailing whitespace and leaves extension text untouched. */
export function formatPhoneInput(text: string, country: string): string {
  const body = text.trimEnd();

  if (!phoneNumberCharacters.test(body)) return text;

  const formatted = new AsYouType(isPhoneCountry(country) ? country : undefined).input(body);

  return formatted + text.slice(body.length);
}

/** Formats the new text and changes the selected country only if an international number identifies one. */
export function replacePhoneInput(value: PhoneAnswerInput, text: string): PhoneAnswerInput {
  const country = phoneCountryFromInternational(text) ?? value.country;

  return { country, text: formatPhoneInput(text, country) };
}

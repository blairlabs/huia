import { COUNTRIES, type Country } from "./countries";

export { COUNTRIES, type Country };

const COUNTRY_BY_CODE = new Map(COUNTRIES.map((country) => [country.code, country]));

const COUNTRY_BY_LOOKUP = new Map(
  COUNTRIES.flatMap((country) => [
    [country.code.toLowerCase(), country],
    [country.name.toLowerCase(), country],
  ]),
);

export function countryByCode(code: string): Country | undefined {
  return COUNTRY_BY_CODE.get(code);
}

export function isCountryCode(value: string): boolean {
  return COUNTRY_BY_CODE.has(value);
}

export function countryName(code: string): string {
  return countryByCode(code)?.name ?? code;
}

export function findCountry(codeOrName: string): Country | undefined {
  return COUNTRY_BY_LOOKUP.get(codeOrName.trim().toLowerCase());
}

export function flagUrl(code: string): string {
  return `/flags/${code.toLowerCase()}.png`;
}

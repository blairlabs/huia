import { describe, expect, it } from "vite-plus/test";
import {
  FALLBACK_PHONE_COUNTRY,
  formatPhoneInput,
  phoneAnswerDisplay,
  phoneAnswerError,
  phoneAnswerSearchText,
  phoneAnswerText,
  phoneCountries,
  phoneCountryForLocale,
  phoneCountryFromInternational,
  phoneInputFromStored,
  replacePhoneCountry,
  replacePhoneInput,
  storedPhoneAnswer,
} from "@/shared/phone";

const NZ_NUMBER = { country: "NZ", text: "021 123 4567" };

describe("phoneCountryForLocale", () => {
  it("takes the region from the locale", () => {
    expect(phoneCountryForLocale("en-NZ")).toBe("NZ");
    expect(phoneCountryForLocale("en-US")).toBe("US");
  });

  it("falls back to New Zealand", () => {
    expect(phoneCountryForLocale(undefined)).toBe(FALLBACK_PHONE_COUNTRY);
    expect(phoneCountryForLocale("eo")).toBe(FALLBACK_PHONE_COUNTRY);
    expect(phoneCountryForLocale("not a locale")).toBe(FALLBACK_PHONE_COUNTRY);
  });
});

describe("phoneCountries", () => {
  it("lists every country with its dialling code, name and flag", () => {
    const countries = phoneCountries();
    const nz = countries.find((country) => country.code === "NZ");

    expect(nz).toEqual({ code: "NZ", dialCode: "+64", flag: "🇳🇿", name: "New Zealand" });
    expect(countries.find((country) => country.code === "US")?.dialCode).toBe("+1");
  });
});

describe("storedPhoneAnswer", () => {
  it("stores the chosen country and the E.164 number", () => {
    expect(storedPhoneAnswer(NZ_NUMBER)).toEqual({ country: "NZ", e164: "+64211234567" });
  });

  it("reads a spreadsheet's text marker off an exported number", () => {
    expect(storedPhoneAnswer({ country: "NZ", text: "'+64211234567" })).toEqual({
      country: "NZ",
      e164: "+64211234567",
    });
  });

  it("takes the country from an international number", () => {
    expect(storedPhoneAnswer({ country: "NZ", text: "+1 212 555 0123" })).toEqual({
      country: "US",
      e164: "+12125550123",
    });
  });

  it("stores nothing for an empty or unknown answer", () => {
    expect(storedPhoneAnswer({ country: "NZ", text: "  " })).toBeNull();
    expect(storedPhoneAnswer({ country: "ZZ", text: "021 123 4567" })).toBeNull();
    expect(storedPhoneAnswer({ country: "NZ", text: "not a number" })).toBeNull();
  });
});

describe("phoneAnswerError", () => {
  it("accepts a number that is valid for its country", () => {
    expect(phoneAnswerError("Mobile", NZ_NUMBER)).toBeNull();
    expect(phoneAnswerError("Mobile", { country: "US", text: "(212) 555-0123" })).toBeNull();
  });

  it("says what is wrong with a number it cannot accept", () => {
    expect(phoneAnswerError("Mobile", { country: "NZ", text: "12" })).toBe(
      "Mobile is too short for New Zealand",
    );
    expect(phoneAnswerError("Mobile", { country: "NZ", text: "0211234567890123456" })).toBe(
      "Mobile is too long for New Zealand",
    );
    expect(phoneAnswerError("Mobile", { country: "NZ", text: "021 123 45" })).toBe(
      "Mobile must be a valid New Zealand phone number",
    );
    expect(phoneAnswerError("Mobile", { country: "NZ", text: "abc" })).toBe(
      "Mobile must be a valid New Zealand phone number",
    );
  });

  it("leaves an empty answer to the required check", () => {
    expect(phoneAnswerError("Mobile", { country: "NZ", text: "" })).toBeNull();
  });
});

describe("formatPhoneInput", () => {
  it("formats the digits in the selected country's shape", () => {
    expect(formatPhoneInput("0211234567", "NZ")).toBe("021 123 4567");
    expect(formatPhoneInput("2125550123", "US")).toBe("(212) 555-0123");
  });

  it("keeps international input in its own shape", () => {
    expect(formatPhoneInput("+64211234567", "US")).toBe("+64 21 123 4567");
  });

  it("reads the entered number as national digits when the country changes", () => {
    expect(replacePhoneCountry({ country: "NZ", text: "+64 21 123 4567" }, "US")).toEqual({
      country: "US",
      text: "(211) 234-567",
    });
    expect(replacePhoneCountry({ country: "US", text: "021 555 7788" }, "NZ")).toEqual({
      country: "NZ",
      text: "021 555 7788",
    });
  });
});

describe("replacePhoneInput", () => {
  it("switches the country when the visitor types a leading +", () => {
    expect(replacePhoneInput(NZ_NUMBER, "+1 212 555 0123")).toEqual({
      country: "US",
      text: "+1 212 555 0123",
    });
    expect(phoneCountryFromInternational("+64 21 123 4567")).toBe("NZ");
    expect(phoneCountryFromInternational("021 123 4567")).toBeUndefined();
  });
});

describe("stored answer display", () => {
  it("shows a stored number in international form and back in national form for editing", () => {
    const stored = { country: "NZ", e164: "+64211234567" };

    expect(phoneAnswerDisplay(stored)).toBe("+64 21 123 4567");
    expect(phoneInputFromStored(stored)).toEqual({ country: "NZ", text: "021 123 4567" });
    expect(phoneAnswerText(stored)).toBe("+64211234567");
  });

  it("makes a stored number findable by its digits and national shape", () => {
    const search = phoneAnswerSearchText({ country: "NZ", e164: "+64211234567" });

    expect(search).toContain("64211234567");
    expect(search).toContain("021 123 4567");
    expect(search).toContain("211234567");
    expect(search).toContain("0211234567");
  });
});

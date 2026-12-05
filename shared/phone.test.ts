import { describe, expect, it } from "vite-plus/test";
import {
  FALLBACK_COUNTRY,
  formatPhoneInput,
  phoneAnswerDisplay,
  phoneAnswerError,
  phoneAnswerInputFromString,
  phoneAnswerSearchText,
  phoneAnswerText,
  phoneCountries,
  phoneCountryFromInternational,
  countryOrDefault,
  phoneInputFromStored,
  replacePhoneCountry,
  replacePhoneInput,
  storedPhoneAnswer,
} from "@/shared/phone";

const NZ_NUMBER = { country: "NZ", text: "021 123 4567" };

describe("countryOrDefault", () => {
  it("keeps a supported country and otherwise falls back to New Zealand", () => {
    expect(countryOrDefault("AU")).toBe("AU");
    expect(countryOrDefault(undefined)).toBe(FALLBACK_COUNTRY);
    expect(countryOrDefault("")).toBe(FALLBACK_COUNTRY);
    expect(countryOrDefault("ZZ")).toBe(FALLBACK_COUNTRY);
  });
});

describe("default country", () => {
  it("stores a national number typed against the default country in New Zealand", () => {
    const typed = replacePhoneInput({ country: FALLBACK_COUNTRY, text: "" }, "0211234567");

    expect(typed).toEqual(NZ_NUMBER);
    expect(storedPhoneAnswer(typed)).toEqual({ country: "NZ", e164: "+64211234567" });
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

  it("refuses a number with an extension instead of dropping it", () => {
    const withExtension = { country: "NZ", text: "021 123 4567 ext 5" };

    expect(phoneAnswerError("Mobile", withExtension)).toBe("Mobile can't include an extension");
    expect(phoneAnswerError("Mobile", { country: "NZ", text: "021 123 4567 x5" })).toBe(
      "Mobile can't include an extension",
    );
    expect(storedPhoneAnswer(withExtension)).toBeNull();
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
  it.each([" ext 5", " x5", " #5", ";ext=5"])(
    "preserves a pasted or typed extension (%s) so validation can reject it",
    (extension) => {
      const text = NZ_NUMBER.text + extension;
      const pasted = replacePhoneInput(NZ_NUMBER, text);
      let typed = NZ_NUMBER;

      for (const character of extension) typed = replacePhoneInput(typed, typed.text + character);

      expect(pasted.text).toBe(text);
      expect(typed).toEqual(pasted);
      expect(replacePhoneCountry(typed, "AU").text).toBe(text);
      expect(phoneAnswerError("Mobile", typed)).toBe("Mobile can't include an extension");
      expect(storedPhoneAnswer(typed)).toBeNull();
    },
  );

  it("switches the country when the visitor types a leading +", () => {
    expect(replacePhoneInput(NZ_NUMBER, "+1 212 555 0123")).toEqual({
      country: "US",
      text: "+1 212 555 0123",
    });
    expect(phoneCountryFromInternational("+64 21 123 4567")).toBe("NZ");
    expect(phoneCountryFromInternational("021 123 4567")).toBeUndefined();
  });
});

describe("phoneAnswerInputFromString", () => {
  it("reads a local number in the given country and an international one in its own", () => {
    expect(phoneAnswerInputFromString("021 123 4567", "NZ")).toEqual({
      country: "NZ",
      text: "021 123 4567",
    });

    expect(phoneAnswerInputFromString("+61 412 345 678", "NZ")).toEqual({
      country: "AU",
      text: "+61 412 345 678",
    });

    expect(storedPhoneAnswer(phoneAnswerInputFromString("021 123 4567", "NZ"))).toEqual({
      country: "NZ",
      e164: "+64211234567",
    });
  });
});

describe("stored answer display", () => {
  it("shows a stored number in international form and back in national form for editing", () => {
    const stored = { country: "NZ", e164: "+64211234567" };

    expect(phoneAnswerDisplay(stored)).toBe("+64 21 123 4567");
    expect(phoneInputFromStored(stored)).toEqual({ country: "NZ", text: "021 123 4567" });
    expect(phoneAnswerText(stored)).toBe("+64211234567");
  });

  it.each(["+80012345678", "+870773111632"])(
    "reopens the non-geographic number %s in international form so saving keeps it",
    (e164) => {
      const stored = { country: "NZ", e164 };
      const reopened = phoneInputFromStored(stored);

      expect(reopened.text.startsWith("+")).toBe(true);
      expect(phoneAnswerError("Mobile", reopened)).toBeNull();
      expect(storedPhoneAnswer(reopened)).toEqual(stored);
    },
  );

  it("still shows and reopens a stored number whose country disagrees with it", () => {
    const stored = { country: "NZ", e164: "+442079460958" };

    expect(phoneAnswerDisplay(stored)).toBe("+44 20 7946 0958");
    expect(phoneInputFromStored(stored)).toEqual({ country: "NZ", text: "+44 20 7946 0958" });
    expect(storedPhoneAnswer(phoneInputFromStored(stored))?.e164).toBe("+442079460958");
  });

  it("makes a stored number findable by its digits and national shape", () => {
    const search = phoneAnswerSearchText({ country: "NZ", e164: "+64211234567" });

    expect(search).toContain("64211234567");
    expect(search).toContain("021 123 4567");
    expect(search).toContain("211234567");
    expect(search).toContain("0211234567");
  });
});

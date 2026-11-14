import { expect, test } from "vitest";
import { socialLinkSchema } from "@/shared/organisations";

function check(field: Parameters<typeof socialLinkSchema>[0], value: string) {
  const result = socialLinkSchema(field).safeParse(value);

  return result.success ? { value: result.data } : { error: result.error.issues[0]?.message };
}

test("a platform link accepts the platform's domain and its subdomains", () => {
  expect(check("instagramUrl", "https://instagram.com/uoacys")).toEqual({
    value: "https://instagram.com/uoacys",
  });
  expect(check("linkedinUrl", "https://nz.linkedin.com/company/uoacys")).toEqual({
    value: "https://nz.linkedin.com/company/uoacys",
  });
  expect(check("xUrl", "https://twitter.com/uoacys")).toEqual({
    value: "https://twitter.com/uoacys",
  });
});

test("a platform link rejects lookalike domains", () => {
  expect(check("instagramUrl", "https://notinstagram.com/uoacys")).toEqual({
    error: "Instagram link must be on instagram.com",
  });
  expect(check("instagramUrl", "https://instagram.com.example.net/uoacys")).toEqual({
    error: "Instagram link must be on instagram.com",
  });
});

test("a website link accepts any https domain but not http", () => {
  expect(check("websiteUrl", "https://uoacys.nz")).toEqual({ value: "https://uoacys.nz/" });
  expect(check("websiteUrl", "http://uoacys.nz")).toEqual({
    error: "Website link must start with https://",
  });
});

test("a blank social link clears it", () => {
  expect(check("xUrl", "   ")).toEqual({ value: undefined });
});

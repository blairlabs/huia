import { expect, test } from "vite-plus/test";
import { organizationLinkSchema } from "@/shared/organisations";

function check(field: "website" | "instagram" | "x" | "linkedin", value: string) {
  const result = organizationLinkSchema.safeParse({ id: "link", platform: field, url: value });

  return result.success ? { value: result.data.url } : { error: result.error.issues[0]?.message };
}

test("a platform link accepts the platform's domain and its subdomains", () => {
  expect(check("instagram", "https://instagram.com/uoacys")).toEqual({
    value: "https://instagram.com/uoacys",
  });
  expect(check("linkedin", "https://nz.linkedin.com/company/uoacys")).toEqual({
    value: "https://nz.linkedin.com/company/uoacys",
  });
  expect(check("x", "https://twitter.com/uoacys")).toEqual({
    value: "https://twitter.com/uoacys",
  });
});

test("a platform link rejects lookalike domains", () => {
  expect(check("instagram", "https://notinstagram.com/uoacys")).toEqual({
    error: "Instagram link must be on instagram.com",
  });
  expect(check("instagram", "https://instagram.com.example.net/uoacys")).toEqual({
    error: "Instagram link must be on instagram.com",
  });
});

test("a website link accepts any https domain but not http", () => {
  expect(check("website", "https://uoacys.nz")).toEqual({ value: "https://uoacys.nz/" });
  expect(check("website", "http://uoacys.nz")).toEqual({
    error: "Website link must start with https://",
  });
});

test("an organisation link needs a URL", () => {
  expect(check("x", "   ")).toEqual({ error: "Organisation link URL is required" });
});

test.each([
  ["facebook", "https://www.facebook.com/club"],
  ["discord", "https://discord.gg/club"],
  ["discord", "https://discord.com/invite/club"],
  ["tiktok", "https://www.tiktok.com/@club"],
])("organisation links support %s at %s", (platform, url) => {
  expect(organizationLinkSchema.safeParse({ id: "link", platform, url }).success).toBe(true);
});

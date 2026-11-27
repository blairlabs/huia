import { expect, test } from "vite-plus/test";
import { organizationLinkSchema } from "@/shared/organisations";

function check(field: "website" | "instagram" | "x" | "linkedin", value: string) {
  const result = organizationLinkSchema.safeParse({ id: "link", platform: field, url: value });

  return result.success ? { value: result.data.url } : { error: result.error.issues[0]?.message };
}

test("a platform link accepts the platform's domain and its subdomains", () => {
  expect(check("instagram", "https://instagram.com/example.collective")).toEqual({
    value: "https://instagram.com/example.collective",
  });
  expect(check("linkedin", "https://nz.linkedin.com/company/example.collective")).toEqual({
    value: "https://nz.linkedin.com/company/example.collective",
  });
  expect(check("x", "https://twitter.com/example.collective")).toEqual({
    value: "https://twitter.com/example.collective",
  });
});

test("a platform link rejects lookalike domains", () => {
  expect(check("instagram", "https://notinstagram.com/example.collective")).toEqual({
    error: "Instagram link must be on instagram.com",
  });
  expect(check("instagram", "https://instagram.com.example.net/example.collective")).toEqual({
    error: "Instagram link must be on instagram.com",
  });
});

test("a website link accepts any https domain but not http", () => {
  expect(check("website", "https://example.org")).toEqual({ value: "https://example.org/" });
  expect(check("website", "http://example.org")).toEqual({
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

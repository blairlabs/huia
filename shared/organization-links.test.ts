import { expect, test } from "vite-plus/test";
import {
  organizationEmailHref,
  labelOrganizationLinks,
  organizationLinkInputSchema,
} from "@/shared/organization-links";

function check(field: "website" | "instagram" | "x" | "linkedin" | "email", value: string) {
  const result = organizationLinkInputSchema.safeParse({ id: "link", platform: field, url: value });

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

test("an organisation link input allows omitting id for new links and rejects an empty id", () => {
  expect(
    organizationLinkInputSchema.parse({ platform: "website", url: "https://example.org" }),
  ).toEqual({
    platform: "website",
    url: "https://example.org/",
  });
  expect(
    organizationLinkInputSchema.safeParse({
      id: "",
      platform: "website",
      url: "https://example.org",
    }).success,
  ).toBe(false);
});

test.each([
  ["facebook", "https://www.facebook.com/club"],
  ["discord", "https://discord.gg/club"],
  ["discord", "https://discord.com/invite/club"],
  ["tiktok", "https://www.tiktok.com/@club"],
])("organisation links support %s at %s", (platform, url) => {
  expect(organizationLinkInputSchema.safeParse({ id: "link", platform, url }).success).toBe(true);
});

test("a public email address preserves local-part case and normalizes the domain", () => {
  expect(check("email", "  Events+Club@EXAMPLE.ORG  ")).toEqual({
    value: "Events+Club@example.org",
  });
  expect(organizationEmailHref("Events+Club@example.org")).toBe("mailto:Events%2BClub@example.org");
});

test("a public email address accepts an internationalised DNS domain in ASCII form", () => {
  expect(check("email", "Events@CLUB.XN--P1AI")).toEqual({ value: "Events@club.xn--p1ai" });
  expect(organizationEmailHref("Events@club.xn--p1ai")).toBe("mailto:Events@club.xn--p1ai");
});

test.each([
  "",
  "mailto:hello@example.org",
  "https://example.org",
  "Club <hello@example.org>",
  "hello@example.org,other@example.org",
  "hello@example.org;other@example.org",
  "hello@example.org?subject=Hi",
  "hello@example.org?body=Hi",
  "hello@example.org?bcc=other@example.org",
  "hello@example.org%0D%0ABcc:other@example.org",
  "hello@example.org\r\nBcc: other@example.org",
  "hello@example-.org",
  `hello@${"a".repeat(64)}.org`,
  `${"a".repeat(65)}@example.org`,
  `${"a".repeat(64)}@${"a".repeat(63)}.${"a".repeat(63)}.${"a".repeat(63)}.org`,
])("public email rejects non-address input %j", (address) => {
  expect(check("email", address)).toEqual({
    error: "Enter one email address, such as hello@example.com",
  });
  expect(organizationEmailHref(address)).toBeNull();
});

test.each([
  [
    "instagram",
    "https://www.instagram.com/example.collective/?source=bio",
    "Instagram: @example.collective",
  ],
  ["instagram", "https://instagram.com/p/ABC/", "Instagram: instagram.com"],
  ["instagram", "https://instagram.com/explore/", "Instagram: instagram.com"],
  ["x", "https://twitter.com/example_club", "X: @example_club"],
  ["x", "https://x.com/example_club/status/42", "X: x.com"],
  ["x", "https://x.com/settings", "X: x.com"],
  ["linkedin", "https://nz.linkedin.com/company/example-club/", "LinkedIn: @example-club"],
  ["linkedin", "https://linkedin.com/feed/", "LinkedIn: linkedin.com"],
  ["tiktok", "https://www.tiktok.com/@example.club/", "TikTok: @example.club"],
  ["tiktok", "https://www.tiktok.com/@example.club/video/42", "TikTok: tiktok.com"],
  ["facebook", "https://www.facebook.com/profile.php?id=123", "Facebook: facebook.com"],
  ["discord", "https://discord.gg/example-club", "Discord: discord.gg"],
  ["website", "https://www.example.org/club?ref=xyz#footer", "Website: example.org"],
  ["website", "https://x.com/example_club", "Website: x.com"],
  ["website", "not a URL", "Website"],
  ["email", "Events+Club@example.org", "Email: Events+Club@example.org"],
] as const)("labels %s link %s as %s", (platform, url, label) => {
  expect(labelOrganizationLinks([{ id: "link", platform, url }]).map((item) => item.label)).toEqual(
    [label],
  );
});

test("email, website and recognised Instagram tooltips omit the platform prefix", () => {
  const links = [
    { id: "one", platform: "email", url: "Events+Club@example.org" },
    { id: "two", platform: "instagram", url: "https://instagram.com/club.profile/" },
    { id: "three", platform: "instagram", url: "https://instagram.com/p/ABC/" },
    { id: "four", platform: "website", url: "https://www.example.org/club?ref=xyz#footer" },
  ] as const;

  expect(labelOrganizationLinks(links).map(({ label, tooltip }) => [label, tooltip])).toEqual([
    ["Email: Events+Club@example.org", "Events+Club@example.org"],
    ["Instagram: @club.profile", "@club.profile"],
    ["Instagram: instagram.com", "Instagram: instagram.com"],
    ["Website: example.org", "example.org"],
  ]);
});

test("different destinations with the same short label include their path and query", () => {
  const links = [
    { id: "one", platform: "website", url: "https://club.example.org/membership" },
    { id: "two", platform: "website", url: "https://club.example.org/volunteer" },
    { id: "three", platform: "facebook", url: "https://facebook.com/profile.php?id=123" },
    { id: "four", platform: "facebook", url: "https://facebook.com/profile.php?id=456" },
  ] as const;

  expect(labelOrganizationLinks(links).map(({ label, tooltip }) => [label, tooltip])).toEqual([
    ["Website: club.example.org/membership", "club.example.org/membership"],
    ["Website: club.example.org/volunteer", "club.example.org/volunteer"],
    ["Facebook: facebook.com/profile.php?id=123", "Facebook: facebook.com/profile.php?id=123"],
    ["Facebook: facebook.com/profile.php?id=456", "Facebook: facebook.com/profile.php?id=456"],
  ]);
});

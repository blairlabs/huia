import { expect, test } from "vite-plus/test";
import { campaignBodyError } from "@/shared/campaigns";
import { CAMPAIGN_BODY_MAX_CHARS } from "@/shared/limits";
import { safeAbsoluteLinkHref, safePublicLinkHref } from "@/shared/rich-text-links";
import { buildTestVariableMap } from "@/shared/template-variables";

test("safeAbsoluteLinkHref allows only absolute http, https, and mailto URLs", () => {
  expect(safeAbsoluteLinkHref("https://example.com/path?a=1")).toBe("https://example.com/path?a=1");
  expect(safeAbsoluteLinkHref("http://example.com")).toBe("http://example.com/");
  expect(safeAbsoluteLinkHref("mailto:hello@example.com")).toBe("mailto:hello@example.com");
  expect(safeAbsoluteLinkHref("ftp://example.com")).toBeNull();
  expect(safeAbsoluteLinkHref("/events/meetup")).toBeNull();
  expect(safeAbsoluteLinkHref("//example.com")).toBeNull();
  expect(safeAbsoluteLinkHref("javascript:alert(1)")).toBeNull();
  expect(safeAbsoluteLinkHref("https://example.com/has space")).toBeNull();
  expect(safeAbsoluteLinkHref("")).toBeNull();
});

test("safePublicLinkHref additionally allows root-relative paths", () => {
  expect(safePublicLinkHref("/events/meetup")).toBe("/events/meetup");
  expect(safePublicLinkHref("//evil.example")).toBeNull();
  expect(safePublicLinkHref("https://example.com")).toBe("https://example.com/");
});

test("buildTestVariableMap fills admin details and bracketed field labels", () => {
  expect(
    buildTestVariableMap({ name: "Olivia Owner", email: "olivia@huia.test" }, [
      { key: "dietary", label: "Dietary requirements" },
      { key: "name", label: "Shadowed" },
    ]),
  ).toEqual({
    name: "Olivia Owner",
    email: "olivia@huia.test",
    dietary: "[Dietary requirements]",
  });

  expect(buildTestVariableMap({ name: "  ", email: "olivia@huia.test" }, [])).toEqual({
    name: "olivia@huia.test",
    email: "olivia@huia.test",
  });
});

test("campaignBodyError rejects empty and oversized rich text", () => {
  expect(campaignBodyError(undefined)).toBe("A message is required");
  expect(campaignBodyError({ content: [{ content: [{ text: "   " }] }] })).toBe(
    "A message is required",
  );
  expect(campaignBodyError({ content: [{ content: [{ text: "Hello" }] }] })).toBeUndefined();
  expect(
    campaignBodyError({
      content: [{ content: [{ text: "a".repeat(CAMPAIGN_BODY_MAX_CHARS + 1) }] }],
    }),
  ).toBe(`Message must be ${CAMPAIGN_BODY_MAX_CHARS} characters or fewer`);
});

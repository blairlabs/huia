import { expect, test } from "vite-plus/test";
import { campaignBodyError } from "@/shared/campaigns";
import { CAMPAIGN_BODY_MAX_CHARS } from "@/shared/limits";
import { safeEmailLinkHref, safePublicLinkHref } from "@/shared/rich-text-links";
import { buildTestVariableMap } from "@/shared/template-variables";

test("safeEmailLinkHref allows only absolute http, https, and mailto URLs", () => {
  expect(safeEmailLinkHref("https://example.com/path?a=1")).toBe("https://example.com/path?a=1");
  expect(safeEmailLinkHref("http://example.com")).toBe("http://example.com/");
  expect(safeEmailLinkHref("mailto:hello@example.com")).toBe("mailto:hello@example.com");
  expect(safeEmailLinkHref("/events/meetup")).toBeNull();
  expect(safeEmailLinkHref("//example.com")).toBeNull();
  expect(safeEmailLinkHref("javascript:alert(1)")).toBeNull();
  expect(safeEmailLinkHref("https://example.com/has space")).toBeNull();
  expect(safeEmailLinkHref("")).toBeNull();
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

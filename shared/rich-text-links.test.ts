import { expect, test } from "vite-plus/test";
import type { RichTextContent, RichTextNode } from "@/shared/rich-text";
import { campaignBodyError } from "@/shared/campaigns";
import { CAMPAIGN_BODY_MAX_CHARS } from "@/shared/limits";
import {
  orderedListStart,
  safeAbsoluteLinkHref,
  safePublicLinkHref,
} from "@/shared/rich-text-links";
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

test.each([
  [2, 2],
  [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  [2 ** 53, undefined],
  [1, undefined],
  [2.5, undefined],
  ["2", undefined],
])("orderedListStart reads %j as %j", (start, expected) => {
  expect(orderedListStart(start)).toBe(expected);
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

function nestedBulletList(levels: number): RichTextContent {
  let inner: RichTextNode = {
    type: "paragraph",
    content: [{ type: "text", text: "Deep item" }],
  };

  for (let level = 0; level < levels; level += 1) {
    inner = {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: inner.type === "paragraph" ? [inner] : [{ type: "paragraph" }, inner],
        },
      ],
    };
  }

  return { type: "doc", content: [inner] };
}

test("campaignBodyError validates structure, nesting depth, and visible text length", () => {
  expect(campaignBodyError(undefined)).toBe("A message is required");
  expect(campaignBodyError({ type: "doc", content: [{ type: "paragraph" }] })).toBe(
    "A message is required",
  );
  expect(
    campaignBodyError({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "   " }] }],
    }),
  ).toBe("A message is required");

  expect(
    campaignBodyError({
      type: "doc",
      content: [{ type: "paragraph", text: "Direct text on block" }],
    }),
  ).toBe("Message contains unsupported formatting");

  expect(
    campaignBodyError({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: "Unsupported H1" }],
        },
      ],
    }),
  ).toBe("Message contains unsupported formatting");

  expect(
    campaignBodyError({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Unsafe link",
              marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
            },
          ],
        },
      ],
    }),
  ).toBe("Message contains unsupported formatting");

  const maxDepthList = nestedBulletList(6);
  const tooDeepList = nestedBulletList(7);

  expect(campaignBodyError(maxDepthList)).toBeUndefined();
  expect(campaignBodyError(tooDeepList)).toBe("Message has too many nested lists");

  expect(
    campaignBodyError({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "a".repeat(CAMPAIGN_BODY_MAX_CHARS) }],
        },
      ],
    }),
  ).toBeUndefined();

  expect(
    campaignBodyError({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "a".repeat(CAMPAIGN_BODY_MAX_CHARS + 1) }],
        },
      ],
    }),
  ).toBe(`Message must be ${CAMPAIGN_BODY_MAX_CHARS} characters or fewer`);
});

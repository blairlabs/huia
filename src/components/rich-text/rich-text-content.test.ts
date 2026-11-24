import { expect, test } from "vite-plus/test";
import {
  prepareEditorContent,
  richTextFieldSchema,
} from "@/components/rich-text/rich-text-content";
import { richTextLinkOptions, richTextSchema } from "@/components/rich-text/rich-text-schema";

test("prepareEditorContent unwraps unsupported blocks and strips unsupported marks without dropping text", () => {
  const legacyDoc = {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Top title" }] },
      {
        type: "blockquote",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Quoted note",
                marks: [{ type: "bold" }, { type: "strike" }, { type: "code" }],
              },
            ],
          },
        ],
      },
      { type: "horizontalRule" },
      { type: "codeBlock", content: [{ type: "text", text: "snippet" }] },
      { type: "paragraph", content: [{ type: "text", text: "Trailing paragraph" }] },
    ],
  };

  const prepared = prepareEditorContent(richTextSchema, legacyDoc);

  expect(prepared).toEqual({
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Top title" }] },
      {
        type: "paragraph",
        content: [{ type: "text", marks: [{ type: "bold" }], text: "Quoted note" }],
      },
      { type: "paragraph", content: [{ type: "text", text: "snippet" }] },
      { type: "paragraph", content: [{ type: "text", text: "Trailing paragraph" }] },
    ],
  });

  expect(() => richTextSchema.nodeFromJSON(prepared)).not.toThrow();
});

test("prepareEditorContent normalizes a legacy H1-only document to H2", () => {
  const legacyHeadingOnly = {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Legacy heading" }] },
    ],
  };

  expect(prepareEditorContent(richTextSchema, legacyHeadingOnly)).toEqual({
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Legacy heading" }] },
    ],
  });
});

test("prepareEditorContent ensures listItem starts with a paragraph when unwrapping non-paragraph first blocks", () => {
  const legacyList = {
    type: "doc",
    content: [
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              {
                type: "heading",
                attrs: { level: 1 },
                content: [{ type: "text", text: "Item heading" }],
              },
            ],
          },
          {
            type: "listItem",
            content: [
              {
                type: "bulletList",
                content: [
                  {
                    type: "listItem",
                    content: [{ type: "paragraph", content: [{ type: "text", text: "Nested" }] }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  const prepared = prepareEditorContent(richTextSchema, legacyList);

  expect(prepared).toEqual({
    type: "doc",
    content: [
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              { type: "paragraph" },
              {
                type: "heading",
                attrs: { level: 2 },
                content: [{ type: "text", text: "Item heading" }],
              },
            ],
          },
          {
            type: "listItem",
            content: [
              { type: "paragraph" },
              {
                type: "bulletList",
                content: [
                  {
                    type: "listItem",
                    content: [{ type: "paragraph", content: [{ type: "text", text: "Nested" }] }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  expect(() => richTextSchema.nodeFromJSON(prepared)).not.toThrow();
});

test("prepareEditorContent leaves valid formatted documents untouched and structurally equal", () => {
  const raw = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Bold ", marks: [{ type: "bold" }] },
          { type: "hardBreak", marks: [{ type: "bold" }] },
          {
            type: "text",
            text: "link",
            marks: [{ type: "link", attrs: { href: "https://example.com" } }],
          },
        ],
      },
    ],
  };

  const fromTiptap = richTextSchema.nodeFromJSON(raw);
  const serialized = richTextFieldSchema.parse(fromTiptap.toJSON());

  if (!serialized) throw new Error("Expected serialized rich text document");

  const prepared = prepareEditorContent(richTextSchema, serialized);

  expect(prepared).toBe(serialized);
  expect(fromTiptap.eq(richTextSchema.nodeFromJSON(prepared))).toBe(true);
});

test("richTextLinkOptions enforces http, https, and mailto for both setLink and autolink/paste", () => {
  expect(richTextLinkOptions.isAllowedUri("https://example.com")).toBe(true);
  expect(richTextLinkOptions.isAllowedUri("http://example.com")).toBe(true);
  expect(richTextLinkOptions.isAllowedUri("mailto:hello@example.com")).toBe(true);
  expect(richTextLinkOptions.isAllowedUri("ftp://example.com")).toBe(false);
  expect(richTextLinkOptions.isAllowedUri("javascript:alert(1)")).toBe(false);

  expect(richTextLinkOptions.shouldAutoLink("https://example.com")).toBe(true);
  expect(richTextLinkOptions.shouldAutoLink("http://example.com")).toBe(true);
  expect(richTextLinkOptions.shouldAutoLink("mailto:hello@example.com")).toBe(true);
  expect(richTextLinkOptions.shouldAutoLink("ftp://example.com")).toBe(false);
  expect(richTextLinkOptions.shouldAutoLink("javascript:alert(1)")).toBe(false);
});

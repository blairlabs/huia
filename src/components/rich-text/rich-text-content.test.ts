import { getSchema } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { expect, test } from "vite-plus/test";
import {
  prepareEditorContent,
  richTextFieldSchema,
} from "@/components/rich-text/rich-text-content";
import { safeEmailLinkHref } from "@/shared/rich-text-links";

const editorSchema = getSchema([
  StarterKit.configure({
    heading: { levels: [2, 3] },
    link: {
      openOnClick: false,
      autolink: true,
      protocols: ["http", "https", "mailto"],
      isAllowedUri: (url) => safeEmailLinkHref(url) !== null,
    },
    blockquote: false,
    code: false,
    codeBlock: false,
    horizontalRule: false,
    strike: false,
    underline: false,
  }),
]);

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

  const prepared = prepareEditorContent(editorSchema, legacyDoc);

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

  expect(() => editorSchema.nodeFromJSON(prepared)).not.toThrow();
});

test("prepareEditorContent normalizes a legacy H1-only document to H2", () => {
  const legacyHeadingOnly = {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Legacy heading" }] },
    ],
  };

  expect(prepareEditorContent(editorSchema, legacyHeadingOnly)).toEqual({
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Legacy heading" }] },
    ],
  });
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

  const fromTiptap = editorSchema.nodeFromJSON(raw);
  const serialized = richTextFieldSchema.parse(fromTiptap.toJSON());

  if (!serialized) throw new Error("Expected serialized rich text document");

  const prepared = prepareEditorContent(editorSchema, serialized);

  expect(prepared).toBe(serialized);
  expect(fromTiptap.eq(editorSchema.nodeFromJSON(prepared))).toBe(true);
});

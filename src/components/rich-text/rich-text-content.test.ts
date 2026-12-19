import type { RefObject } from "react";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import type { JSONContent } from "@tiptap/react";
import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import {
  parseRichTextField,
  prepareEditorContent,
  richTextFieldSchema,
} from "@/components/rich-text/rich-text-content";
import { richTextLinkOptions, richTextSchema } from "@/components/rich-text/rich-text-schema";
import { syncEditorContent } from "@/components/rich-text/use-tiptap-content-sync";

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

function createSyncHarness(initial: JSONContent) {
  let state = EditorState.create({ doc: richTextSchema.nodeFromJSON(initial) });
  let setContentCalls = 0;

  return {
    get state() {
      return state;
    },
    get setContentCalls() {
      return setContentCalls;
    },
    schema: richTextSchema,
    setSelection(pos: number) {
      state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos)));
    },
    insertText(text: string): JSONContent {
      state = state.apply(state.tr.insertText(text));

      const json = richTextFieldSchema.parse(state.doc.toJSON());

      if (!json) throw new Error("Expected serialized document");

      return json;
    },
    commands: {
      setContent(content: JSONContent | string) {
        setContentCalls += 1;

        const nextDoc =
          content === ""
            ? richTextSchema.nodeFromJSON({ type: "doc", content: [{ type: "paragraph" }] })
            : richTextSchema.nodeFromJSON(content);

        state = EditorState.create({
          doc: nextDoc,
          selection: TextSelection.atEnd(nextDoc),
        });

        return true;
      },
    },
  };
}

test("editing a legacy description preserves caret position across controlled echo and autosave response", () => {
  const legacyDescription = {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Welcome" }] },
      {
        type: "blockquote",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Hello world" }] }],
      },
    ],
  };

  const prepared = prepareEditorContent(richTextSchema, legacyDescription);

  if (!prepared) throw new Error("Expected prepared legacy document");

  const editor = createSyncHarness(prepared);
  const lastEmittedRef: RefObject<JSONContent | undefined> = { current: undefined };

  const helloPos = editor.state.doc
    .textBetween(0, editor.state.doc.content.size, "\n")
    .indexOf("Hello");

  expect(helloPos).toBeGreaterThan(0);

  let caretInHello = 0;

  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text === "Hello world") {
      caretInHello = pos + "Hello".length;
    }
  });

  editor.setSelection(caretInHello);

  const emitted = editor.insertText(" there");
  lastEmittedRef.current = emitted;

  const expectedCaret = editor.state.selection.from;
  const autosavedClone = structuredClone(emitted);

  syncEditorContent(editor, emitted, {
    emitUpdate: false,
    lastEmittedRef,
    prepare: prepareEditorContent,
    onExternalSync: () => {
      lastEmittedRef.current = undefined;
    },
  });

  syncEditorContent(editor, autosavedClone, {
    emitUpdate: false,
    lastEmittedRef,
    prepare: prepareEditorContent,
    onExternalSync: () => {
      lastEmittedRef.current = undefined;
    },
  });

  expect(editor.setContentCalls).toBe(0);
  expect(editor.state.doc.textContent).toBe("WelcomeHello there world");
  expect(editor.state.selection.from).toBe(expectedCaret);
});

test("syncEditorContent clears lastEmittedRef on external sync so reverting to an earlier value still applies", () => {
  const initial: JSONContent = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "Start" }] }],
  };

  const editor = createSyncHarness(initial);
  const lastEmittedRef: RefObject<JSONContent | undefined> = { current: undefined };

  editor.setSelection(6);
  const docA = editor.insertText(" A");
  lastEmittedRef.current = docA;

  const docB: JSONContent = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "External B" }] }],
  };

  const clearEmitted = () => {
    lastEmittedRef.current = undefined;
  };

  syncEditorContent(editor, docB, {
    emitUpdate: false,
    lastEmittedRef,
    prepare: prepareEditorContent,
    onExternalSync: clearEmitted,
  });

  expect(editor.state.doc.textContent).toBe("External B");
  expect(lastEmittedRef.current).toBeUndefined();

  syncEditorContent(editor, docA, {
    emitUpdate: false,
    lastEmittedRef,
    prepare: prepareEditorContent,
    onExternalSync: clearEmitted,
  });

  expect(editor.state.doc.textContent).toBe("Start A");
  expect(editor.setContentCalls).toBe(2);
});

test("parseRichTextField returns editor JSON and empty content as values", () => {
  const doc = { type: "doc", content: [{ type: "paragraph" }] };

  expect(parseRichTextField(doc)).toEqual(Result.succeed(doc));
  expect(parseRichTextField(undefined)).toEqual(Result.succeed(undefined));
});

test("parseRichTextField accepts the real editor serialization of formatted content", () => {
  const node = richTextSchema.nodeFromJSON({
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Title" }] },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "bold", marks: [{ type: "bold" }] },
          {
            type: "text",
            text: "link",
            marks: [{ type: "link", attrs: { href: "https://example.com" } }],
          },
        ],
      },
    ],
  });

  const doc = richTextFieldSchema.parse(node.toJSON());

  const result = parseRichTextField(doc);

  if (Result.isFailure(result)) throw result.failure;

  expect(result.success).toEqual(doc);
});

test("parseRichTextField returns a tagged failure for a malformed child node", () => {
  const result = parseRichTextField({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "x", attrs: { size: 1n } }] }],
  });

  if (Result.isSuccess(result)) throw new Error("expected a failure");

  expect(result.failure._tag).toBe("RichTextFieldInvalid");
  expect(result.failure.operation).toBe("parseRichTextField");
  expect(result.failure.reason).toBe("SchemaRejected");
  expect(result.failure.cause).toBeDefined();
});

test("parseRichTextField rejects a document whose root is not a doc", () => {
  expect(Result.isFailure(parseRichTextField({ type: "paragraph" }))).toBe(true);
});

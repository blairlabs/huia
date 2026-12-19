import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { parseEditorDocument } from "@/components/rich-text/editor-document";
import { richTextSchema } from "@/components/rich-text/rich-text-schema";
import { shouldNeverHappen } from "@/shared/defects";

test("parses content that fits the editor schema", () => {
  const document = Result.getOrThrow(
    parseEditorDocument(richTextSchema, {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }],
    }),
  );

  expect(document.textContent).toBe("Hello");
});

test("returns an IncompatibleDocument failure carrying the RangeError for an unknown node type", () => {
  const failure = Result.match(
    parseEditorDocument(richTextSchema, { type: "doc", content: [{ type: "blockquote" }] }),
    {
      onSuccess: () => shouldNeverHappen("Expected a failure result"),
      onFailure: (error) => error,
    },
  );

  expect(failure._tag).toBe("EditorDocumentError");
  expect(failure).toMatchObject({
    operation: "parseEditorDocument",
    reason: "IncompatibleDocument",
  });
  expect(failure.cause).toBeInstanceOf(RangeError);
});

test("lets an error that is not a RangeError propagate as a defect", () => {
  const brokenSchema = {
    nodeFromJSON: () => {
      throw new TypeError("schema internals broke");
    },
  };

  expect(() => parseEditorDocument(brokenSchema, { type: "doc" })).toThrow(TypeError);
});

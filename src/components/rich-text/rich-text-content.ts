import type { Node as ProseMirrorNode, Schema } from "@tiptap/pm/model";
import type { JSONContent } from "@tiptap/react";
import { Data, Result } from "effect";
import { z } from "zod";
import { parseEditorDocument } from "@/components/rich-text/editor-document";
import { richTextContentSchema } from "@/shared/rich-text";
import type { RichTextContent } from "@/shared/rich-text";

export type { RichTextContent };

/** Empty Tiptap/ProseMirror document containing a single empty paragraph node. */
export const EMPTY_RICH_TEXT_CONTENT: RichTextContent = {
  type: "doc",
  content: [{ type: "paragraph" }],
};

/** Shared Tailwind typography classes for rendered rich-text headings, paragraphs, lists, and links. */
export const richTextContentClass =
  "[&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:first:mt-0 [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:first:mt-0 [&_p]:mb-2 [&_p]:last:mb-0 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_li_p]:my-0 [&_a]:underline [&_a]:underline-offset-2";

/** Zod schema accepting Tiptap `JSONContent | undefined` and casting it to `RichTextContent | undefined` for server-side validation. */
export const richTextFieldSchema = z.custom<JSONContent | undefined>().transform((content) => {
  // SAFETY: Tiptap's JSON is structurally the same as the validator shape; the server validates the full shape.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Tiptap's JSON is structurally the same; the server validates the full shape.
  return content as RichTextContent | undefined;
});

/** Failure returned when editor JSON does not match the persisted rich-text shape. */
export class RichTextFieldInvalid extends Data.TaggedError("RichTextFieldInvalid")<{
  readonly operation: "parseRichTextField";
  readonly reason: "SchemaRejected";
  readonly cause: unknown;
}> {}

/** Parses editor JSON against the persisted rich-text shape the mutations validate, returning the parsed value or `RichTextFieldInvalid`. */
export function parseRichTextField(
  content: JSONContent | undefined,
): Result.Result<RichTextContent | undefined, RichTextFieldInvalid> {
  const parsed = richTextContentSchema.optional().safeParse(content);

  return parsed.success
    ? Result.succeed(parsed.data)
    : Result.fail(
        new RichTextFieldInvalid({
          operation: "parseRichTextField",
          reason: "SchemaRejected",
          cause: parsed.error,
        }),
      );
}

const ALLOWED_MARKS = new Set(["bold", "italic", "link"]);
const headingLevelSchema = z.number().int();

function normalizeMarks(marks: JSONContent["marks"]): JSONContent["marks"] {
  if (!marks) return undefined;

  const filtered = marks.filter((mark) => ALLOWED_MARKS.has(mark.type));

  return filtered.length > 0 ? filtered : undefined;
}

function normalizeInlineNodes(nodes: readonly JSONContent[] | undefined): JSONContent[] {
  if (!nodes) return [];

  const result: JSONContent[] = [];

  for (const node of nodes) {
    if (node.type === "text") {
      if (!node.text) continue;

      const marks = normalizeMarks(node.marks);

      const next: JSONContent = marks
        ? { type: "text", marks, text: node.text }
        : { type: "text", text: node.text };

      result.push(next);
      continue;
    }

    if (node.type === "hardBreak") {
      const marks = normalizeMarks(node.marks);

      result.push(marks ? { type: "hardBreak", marks } : { type: "hardBreak" });
      continue;
    }

    result.push(...normalizeInlineNodes(node.content));
  }

  return result;
}

function makeParagraph(inline: JSONContent[]): JSONContent {
  return inline.length > 0 ? { type: "paragraph", content: inline } : { type: "paragraph" };
}

function normalizeListItem(node: JSONContent): JSONContent {
  const blocks = normalizeBlockNodes(node.content);

  if (blocks.length === 0) {
    return { type: "listItem", content: [{ type: "paragraph" }] };
  }

  const content = blocks[0]?.type === "paragraph" ? blocks : [{ type: "paragraph" }, ...blocks];

  return { type: "listItem", content };
}

function normalizeBlockNodes(nodes: readonly JSONContent[] | undefined): JSONContent[] {
  if (!nodes) return [];

  const result: JSONContent[] = [];

  for (const node of nodes) {
    // oxlint-disable-next-line typescript/switch-exhaustiveness-check -- JSONContent.type is an open string from TipTap documents; unknown node types are flattened into their children
    switch (node.type) {
      case "paragraph":
      case "codeBlock":
        result.push(makeParagraph(normalizeInlineNodes(node.content)));
        break;
      case "heading": {
        const parsedLevel = headingLevelSchema.safeParse(node.attrs?.level);
        const level = parsedLevel.success && parsedLevel.data >= 3 ? 3 : 2;
        const inline = normalizeInlineNodes(node.content);
        const heading: JSONContent = { type: "heading", attrs: { level } };

        if (inline.length > 0) heading.content = inline;

        result.push(heading);
        break;
      }

      case "bulletList":
      case "orderedList": {
        const items = (node.content ?? []).map(normalizeListItem);

        if (items.length > 0) {
          const list: JSONContent = { type: node.type, content: items };

          if (node.type === "orderedList" && node.attrs) list.attrs = node.attrs;

          result.push(list);
        }

        break;
      }

      case "horizontalRule":
        break;
      case "text":
      case "hardBreak": {
        const inline = normalizeInlineNodes([node]);

        if (inline.length > 0) result.push(makeParagraph(inline));

        break;
      }

      default:
        result.push(...normalizeBlockNodes(node.content));
        break;
    }
  }

  return result;
}

function hasOnlySupportedHeadings(doc: ProseMirrorNode): boolean {
  let valid = true;

  doc.descendants((child) => {
    if (child.type.name === "heading") {
      const parsed = headingLevelSchema.safeParse(child.attrs.level);

      if (!parsed.success || (parsed.data !== 2 && parsed.data !== 3)) valid = false;
    }

    return valid;
  });

  return valid;
}

/** Normalise arbitrary Tiptap `JSONContent` to Huia's supported blocks (paragraphs, h2/h3 headings, bullet/ordered lists) and marks (`bold`, `italic`, `link`), falling back to a single empty paragraph. */
export function normalizeRichTextForEditor(content: JSONContent): JSONContent {
  const blocks = normalizeBlockNodes(content.content);

  return {
    type: "doc",
    content: blocks.length > 0 ? blocks : [{ type: "paragraph" }],
  };
}

/** Check that `content` uses only `schema`'s node and mark types (content rules are not checked) and supported heading levels (h2/h3), returning `content` as-is when valid or normalising it with `normalizeRichTextForEditor` otherwise; returns `undefined` when `content` is `undefined`. */
export function prepareEditorContent(
  schema: Schema,
  content: JSONContent | undefined,
): JSONContent | undefined {
  if (!content) return undefined;

  const parsed = parseEditorDocument(schema, content);

  if (Result.isSuccess(parsed) && hasOnlySupportedHeadings(parsed.success)) return content;

  return normalizeRichTextForEditor(content);
}

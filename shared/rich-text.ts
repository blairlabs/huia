import { v } from "convex/values";
import type { Infer, Validator } from "convex/values";
import { convexToZod } from "convex-helpers/server/zod4";
import { z } from "zod";

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

type RichTextAttrs = Record<string, JsonValue>;

type RichTextMark = { type: string; attrs?: RichTextAttrs };

/** Rich text node with optional attributes, inline marks, text content, and nested child nodes. */
export type RichTextNode = {
  type: string;
  attrs?: RichTextAttrs;
  content?: RichTextNode[];
  marks?: RichTextMark[];
  text?: string;
};

type RequiredValidator<T> = Validator<T, "required", string>;

const jsonPrimitive = v.union(v.string(), v.number(), v.boolean(), v.null());

function jsonValue(depth: number): RequiredValidator<JsonValue> {
  if (depth <= 0) {
    // SAFETY: A leaf JSON value is exactly what jsonPrimitive validates; the cast only restores the required-validator type Convex erases on union.
    return jsonPrimitive as RequiredValidator<JsonValue>;
  }

  const child = jsonValue(depth - 1);

  // SAFETY: The union of the three JSON shapes is exactly JsonValue; the cast restores the required-validator type Convex erases on union.
  return v.union(
    jsonPrimitive,
    v.array(child),
    v.record(v.string(), child),
  ) as RequiredValidator<JsonValue>;
}

// SAFETY: The record validator accepts exactly the JsonValue map declared by RichTextAttrs.
const richTextAttrs = v.record(v.string(), jsonValue(3)) as RequiredValidator<RichTextAttrs>;

// SAFETY: The object validator matches RichTextMark field for field.
const richTextMark = v.object({
  type: v.string(),
  attrs: v.optional(richTextAttrs),
}) as RequiredValidator<RichTextMark>;

function richTextNode(depth: number): RequiredValidator<RichTextNode> {
  // SAFETY: The object validator matches RichTextNode field for field; recursion is bounded by the depth guard.
  return v.object({
    type: v.string(),
    attrs: v.optional(richTextAttrs),
    content: v.optional(v.array(depth > 0 ? richTextNode(depth - 1) : richTextLeaf)),
    marks: v.optional(v.array(richTextMark)),
    text: v.optional(v.string()),
  }) as RequiredValidator<RichTextNode>;
}

// SAFETY: The leaf object validator matches a RichTextNode without content.
const richTextLeaf = v.object({
  type: v.string(),
  attrs: v.optional(richTextAttrs),
  marks: v.optional(v.array(richTextMark)),
  text: v.optional(v.string()),
}) as RequiredValidator<RichTextNode>;

/** Convex validator for a `doc` rich text document with bounded node and attribute nesting depth. */
export const richTextContent = v.object({
  type: v.literal("doc"),
  content: v.optional(v.array(richTextNode(12))),
});

/** TypeScript type inferred from the `richTextContent` validator. */
export type RichTextContent = Infer<typeof richTextContent>;

/** Zod schema derived from `richTextContent` for validating rich text documents at mutation boundaries. */
export const richTextContentSchema = convexToZod(richTextContent).pipe(z.custom<RichTextContent>());

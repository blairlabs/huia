import type { JSONContent } from "@tiptap/react";
import { z } from "zod";
import type { RichTextContent } from "@/convex/schema";

export type { RichTextContent };

// Tailwind preflight sets `list-style: none` on lists, and `prose` has no
// typography plugin behind it. These utilities put the markers back.
export const richTextListClass =
  "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_li_p]:my-0";

// Form field holding a RichTextEditor value. Forms keep Tiptap's loosely typed
// JSONContent (TanStack Form cannot derive field keys from the recursive
// RichTextContent type); parsing narrows it to the `richTextContent` validator
// shape the Convex mutations accept. StarterKit's root node is always `doc`,
// and the server validates the full shape.
export const richTextFieldSchema = z
  .custom<JSONContent | undefined>()
  .transform((content) => content as RichTextContent | undefined);

type PlainTextNode = { text?: string; content?: PlainTextNode[] };

export function richTextToPlainText(content: PlainTextNode | undefined): string {
  if (!content) return "";

  const parts: string[] = [];

  // Adjacent inline text nodes (e.g. a word split at a mark boundary like
  // `he` + bold `llo`) must be concatenated without a separator; a space is
  // only inserted at container/block boundaries so words stay intact.
  function visit(node: PlainTextNode) {
    if (node.text !== undefined) parts.push(node.text);
    if (node.content) {
      node.content.forEach(visit);
      parts.push(" ");
    }
  }

  visit(content);
  return parts.join("").replace(/\s+/g, " ").trim();
}

export function hasRichTextContent(content: PlainTextNode | undefined): boolean {
  return richTextToPlainText(content).length > 0;
}

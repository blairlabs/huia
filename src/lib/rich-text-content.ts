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
export const richTextFieldSchema = z.custom<JSONContent | undefined>().transform((content) => {
  // SAFETY: Tiptap's JSON is structurally the same as the validator shape; the server validates the full shape.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Tiptap's JSON is structurally the same; the server validates the full shape.
  return content as RichTextContent | undefined;
});

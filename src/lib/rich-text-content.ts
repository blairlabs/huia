import type { JSONContent } from "@tiptap/react";
import { z } from "zod";
import type { RichTextContent } from "@/convex/schema";

export type { RichTextContent };

// Form field holding a RichTextEditor value. Forms keep Tiptap's loosely typed
// JSONContent (TanStack Form cannot derive field keys from the recursive
// RichTextContent type); parsing narrows it to the `richTextContent` validator
// shape the Convex mutations accept. StarterKit's root node is always `doc`,
// and the server validates the full shape.
export const richTextFieldSchema = z
  .custom<JSONContent | undefined>()
  .transform((content) => content as RichTextContent | undefined);

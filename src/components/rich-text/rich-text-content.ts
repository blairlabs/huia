import type { JSONContent } from "@tiptap/react";
import { z } from "zod";
import type { RichTextContent } from "@/convex/lib/richText";

export type { RichTextContent };

export const richTextListClass =
  "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_li_p]:my-0";

export const richTextFieldSchema = z.custom<JSONContent | undefined>().transform((content) => {
  // SAFETY: Tiptap's JSON is structurally the same as the validator shape; the server validates the full shape.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Tiptap's JSON is structurally the same; the server validates the full shape.
  return content as RichTextContent | undefined;
});

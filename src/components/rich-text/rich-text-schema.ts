import { getSchema } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { safeAbsoluteLinkHref } from "@/shared/rich-text-links";

/** Tiptap Link extension options restricting autolinked and allowed URIs to `http`, `https`, and `mailto` via `safeAbsoluteLinkHref`. */
export const richTextLinkOptions = {
  openOnClick: false,
  autolink: true,
  protocols: ["http", "https", "mailto"],
  isAllowedUri: (url: string) => safeAbsoluteLinkHref(url) !== null,
  shouldAutoLink: (url: string) => safeAbsoluteLinkHref(url) !== null,
};

/** Tiptap StarterKit extension list configured for h2/h3 headings, paragraphs, lists, bold, italic, and validated links. */
export const richTextExtensions = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    link: richTextLinkOptions,
    blockquote: false,
    code: false,
    codeBlock: false,
    horizontalRule: false,
    strike: false,
    underline: false,
  }),
];

/** ProseMirror `Schema` derived from `richTextExtensions`. */
export const richTextSchema = getSchema(richTextExtensions);

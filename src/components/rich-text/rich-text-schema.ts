import { getSchema } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { safeAbsoluteLinkHref } from "@/shared/rich-text-links";

export const richTextLinkOptions = {
  openOnClick: false,
  autolink: true,
  protocols: ["http", "https", "mailto"],
  isAllowedUri: (url: string) => safeAbsoluteLinkHref(url) !== null,
  shouldAutoLink: (url: string) => safeAbsoluteLinkHref(url) !== null,
};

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

export const richTextSchema = getSchema(richTextExtensions);

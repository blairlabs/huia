import type { JSONContent } from "@tiptap/react";

export function richTextToPlainText(content: unknown): string {
  if (!content || typeof content !== "object") return "";

  const parts: string[] = [];

  // `content` is stored as `v.any()`, so nodes may be malformed (null children,
  // non-array `content`, non-string `text`). Guard each node before recursing so
  // bad data degrades to an empty excerpt instead of crashing the page.
  //
  // Adjacent inline text nodes (e.g. a word split at a mark boundary like
  // `he` + bold `llo`) must be concatenated without a separator; a space is
  // only inserted at container/block boundaries so words stay intact.
  function visit(current: unknown) {
    if (!current || typeof current !== "object") return;
    const node = current as JSONContent;
    if (typeof node.text === "string") parts.push(node.text);
    if (Array.isArray(node.content)) {
      node.content.forEach(visit);
      parts.push(" ");
    }
  }

  visit(content as JSONContent);
  return parts.join("").replace(/\s+/g, " ").trim();
}

export function hasRichTextContent(content: unknown): boolean {
  return richTextToPlainText(content).length > 0;
}

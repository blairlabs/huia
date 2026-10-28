// Plain-text projection of Tiptap rich text, shared by Convex queries and the
// frontend so a card excerpt matches the text the editor stored.
// Keep this module free of server imports so `src/` can bundle it.

export type RichTextPlainTextNode = {
  text?: string;
  content?: RichTextPlainTextNode[];
};

/**
 * Flattens rich text to single-spaced plain text, so a card can show an excerpt
 * without fetching the stored document.
 */
export function richTextToPlainText(content: RichTextPlainTextNode | undefined): string {
  if (!content) return "";

  const parts: string[] = [];

  // Adjacent inline text nodes (e.g. a word split at a mark boundary like
  // `he` + bold `llo`) must be concatenated without a separator; a space is
  // only inserted at container/block boundaries so words stay intact.
  function visit(node: RichTextPlainTextNode) {
    if (node.text !== undefined) parts.push(node.text);

    if (node.content) {
      node.content.forEach(visit);
      parts.push(" ");
    }
  }

  visit(content);

  return parts.join("").replaceAll(/\s+/g, " ").trim();
}

/** Whether rich text has any visible text, such as a description holding only an image. */
export function hasRichTextContent(content: RichTextPlainTextNode | undefined): boolean {
  return richTextToPlainText(content).length > 0;
}

/** At most `maxChars` characters of plain text, with an ellipsis when there is more. */
export function richTextExcerpt(
  content: RichTextPlainTextNode | undefined,
  maxChars: number,
): string {
  const plainText = richTextToPlainText(content);

  if (plainText.length <= maxChars) return plainText;

  return `${plainText.slice(0, maxChars).trimEnd()}…`;
}

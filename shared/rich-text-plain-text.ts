import type { RichTextNode } from "@/convex/schema";

export type RichTextPlainTextNode = Pick<RichTextNode, "text" | "content">;

export function richTextToPlainText(content: RichTextPlainTextNode | undefined): string {
  if (!content) return "";

  const parts: string[] = [];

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

export function hasRichTextContent(content: RichTextPlainTextNode | undefined): boolean {
  return richTextToPlainText(content).length > 0;
}

export function richTextExcerpt(
  content: RichTextPlainTextNode | undefined,
  maxChars: number,
): string {
  const plainText = richTextToPlainText(content);

  if (plainText.length <= maxChars) return plainText;

  return `${plainText.slice(0, maxChars).trimEnd()}…`;
}

export function richTextPlainTextLength(content: RichTextPlainTextNode, max: number): number {
  let length = 0;

  function visit(node: RichTextPlainTextNode) {
    if (length > max) return;

    if (node.text !== undefined) length += node.text.length;

    for (const child of node.content ?? []) visit(child);
  }

  visit(content);

  return length;
}

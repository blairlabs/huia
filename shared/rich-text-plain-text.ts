import { cutText } from "@/shared/cut-text";
import type { RichTextContent, RichTextNode } from "@/shared/rich-text";

/** The subset of a rich-text node needed to extract text, without its marks or attributes. */
export type RichTextPlainTextNode = {
  type?: string;
  text?: string;
  content?: RichTextPlainTextNode[];
};

/** Makes paragraphs from nonblank blocks split on consecutive newlines, with single newlines becoming hard breaks. */
export function plainTextToRichText(text: string): RichTextContent {
  const normalized = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");

  const blocks = normalized
    .split(/\n{2,}/)
    .map((block) => block.split("\n"))
    .filter((lines) => lines.some((line) => line.trim().length > 0));

  if (blocks.length === 0) {
    return { type: "doc", content: [{ type: "paragraph" }] };
  }

  const content: RichTextNode[] = blocks.map((lines) => {
    const inline: RichTextNode[] = [];

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index] ?? "";

      if (index > 0) inline.push({ type: "hardBreak" });

      if (line.length > 0) inline.push({ type: "text", text: line });
    }

    return inline.length > 0 ? { type: "paragraph", content: inline } : { type: "paragraph" };
  });

  return { type: "doc", content };
}

/** Flattens rich text to non-blank blocks separated by blank lines, keeping hard breaks within a block. */
export function richTextToPlainText(content: RichTextPlainTextNode | undefined): string {
  if (!content) return "";

  const blocks: string[] = [];
  let block = "";

  function endBlock() {
    if (block.trim().length > 0) blocks.push(block);

    block = "";
  }

  function visit(node: RichTextPlainTextNode) {
    if (node.type === "hardBreak") {
      block += "\n";

      return;
    }

    if (node.text !== undefined) {
      block += node.text;

      return;
    }

    endBlock();
    node.content?.forEach(visit);
    endBlock();
  }

  visit(content);

  return blocks.join("\n\n");
}

/** Checks for non-whitespace text, so formatting and hard breaks alone do not count as content. */
export function hasRichTextContent(content: RichTextPlainTextNode | undefined): boolean {
  return richTextToPlainText(content).length > 0;
}

/** Collapses whitespace into a single line and, if truncated, appends an ellipsis outside the `maxChars` budget. */
export function richTextExcerpt(
  content: RichTextPlainTextNode | undefined,
  maxChars: number,
): string {
  const plainText = richTextToPlainText(content).replaceAll(/\s+/g, " ").trim();

  if (plainText.length <= maxChars) return plainText;

  return `${cutText(plainText, maxChars).trimEnd()}…`;
}

/** Counts UTF-16 code units in node text only and may return a partial total once it exceeds `max`. */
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

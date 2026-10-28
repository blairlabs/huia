import { Fragment } from "react";
import type { ReactNode } from "react";
import type { RichTextContent } from "@/lib/rich-text-content";

type RichTextNode = NonNullable<RichTextContent["content"]>[number];

/**
 * Renders stored rich text as React elements, so a public page shows the text
 * on its first render without loading Tiptap or ProseMirror.
 */
export function RichTextRenderer({ content }: { content?: RichTextContent }) {
  if (!content) return null;
  return <div className="prose prose-zinc max-w-none">{renderRichTextNodes(content.content)}</div>;
}

function renderRichTextNodes(nodes: readonly RichTextNode[] | undefined): ReactNode[] | null {
  if (!nodes || nodes.length === 0) return null;
  return nodes.map((node, index) => renderRichTextNode(node, index));
}

function renderRichTextNode(node: RichTextNode, key: number): ReactNode {
  switch (node.type) {
    case "text":
      return <Fragment key={key}>{renderRichTextMarks(node)}</Fragment>;
    case "paragraph":
      return <p key={key}>{renderRichTextNodes(node.content) ?? <br />}</p>;
    case "bulletList":
      return <ul key={key}>{renderRichTextNodes(node.content)}</ul>;
    case "listItem":
      return <li key={key}>{renderRichTextNodes(node.content)}</li>;
    case "hardBreak":
      return <br key={key} />;
    default:
      // Pasting can store nodes the toolbar does not offer. Keep their text
      // visible; the stored schema stays unchanged.
      return <Fragment key={key}>{renderRichTextNodes(node.content) ?? node.text}</Fragment>;
  }
}

function renderRichTextMarks(node: RichTextNode): ReactNode {
  let content: ReactNode = node.text ?? "";
  for (const mark of node.marks ?? []) {
    if (mark.type === "bold") content = <strong>{content}</strong>;
    if (mark.type === "italic") content = <em>{content}</em>;
  }
  return content;
}

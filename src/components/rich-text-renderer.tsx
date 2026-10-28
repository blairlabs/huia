import { Fragment } from "react";
import type { ReactNode } from "react";
import { richTextListClass, type RichTextContent } from "@/lib/rich-text-content";
import { cn } from "@/lib/utils";

type RichTextNode = NonNullable<RichTextContent["content"]>[number];

/**
 * Renders stored rich text as React elements, so a public page shows the text
 * on its first render without loading Tiptap or ProseMirror.
 */
export function RichTextRenderer({ content }: { content?: RichTextContent }) {
  if (!content) return null;

  return (
    <div className={cn("max-w-none", richTextListClass)}>
      {renderRichTextNodes(content.content)}
    </div>
  );
}

function renderRichTextNodes(nodes: readonly RichTextNode[] | undefined): ReactNode[] | null {
  if (!nodes || nodes.length === 0) return null;

  return nodes.map((node, index) => renderRichTextNode(node, index));
}

function renderRichTextNode(node: RichTextNode, key: number): ReactNode {
  const children = renderRichTextNodes(node.content) ?? node.text;

  switch (node.type) {
    case "text":
      return <Fragment key={key}>{renderRichTextMarks(node)}</Fragment>;
    case "paragraph":
      return <p key={key}>{renderRichTextNodes(node.content) ?? <br />}</p>;
    case "heading":
      return (
        <PublicHeading key={key} level={node.attrs?.level}>
          {children}
        </PublicHeading>
      );
    case "bulletList":
      return <ul key={key}>{renderRichTextNodes(node.content)}</ul>;
    case "orderedList":
      return (
        <ol key={key} start={orderedListStart(node.attrs?.start)}>
          {renderRichTextNodes(node.content)}
        </ol>
      );
    case "listItem":
      return <li key={key}>{renderRichTextNodes(node.content)}</li>;
    case "hardBreak":
      return <br key={key} />;
    default:
      // Pasting can store nodes the toolbar does not offer. Keep their text
      // visible; the stored schema stays unchanged.
      return <Fragment key={key}>{children}</Fragment>;
  }
}

type AttributeValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | AttributeValue[]
  | { [key: string]: AttributeValue };

function isText(value: AttributeValue): value is string {
  return typeof value === "string";
}

// Tiptap stores the first number of an ordered list in `attrs.start`. 1 is the
// default, so the attribute is only written for integers above 1.
function orderedListStart(start: AttributeValue): number | undefined {
  if (!isListStart(start)) return undefined;

  return start;
}

function isListStart(value: AttributeValue): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 2;
}

function PublicHeading({ level, children }: { level: unknown; children: ReactNode }) {
  switch (level) {
    case 1:
      return <h1>{children}</h1>;
    case 2:
      return <h2>{children}</h2>;
    case 3:
      return <h3>{children}</h3>;
    case 4:
      return <h4>{children}</h4>;
    case 5:
      return <h5>{children}</h5>;
    case 6:
      return <h6>{children}</h6>;
    default:
      return <p>{children}</p>;
  }
}

function renderRichTextMarks(node: RichTextNode): ReactNode {
  let content: ReactNode = node.text ?? "";

  for (const mark of node.marks ?? []) {
    if (mark.type === "bold") content = <strong>{content}</strong>;

    if (mark.type === "italic") content = <em>{content}</em>;

    if (mark.type === "link") {
      const href = safePublicLinkHref(mark.attrs?.href);

      if (href) content = <a href={href}>{content}</a>;
    }
  }

  return content;
}

// StarterKit stores link marks without a toolbar button. Only http(s), mailto,
// and same-site paths are written into the page. Anything else stays plain text.
function safePublicLinkHref(href: AttributeValue): string | null {
  if (!isText(href)) return null;
  const trimmed = href.trim();

  if (!trimmed || /[\s\\]/.test(trimmed)) return null;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;

  try {
    const url = new URL(trimmed);

    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:") {
      return url.href;
    }
  } catch {
    return null;
  }

  return null;
}

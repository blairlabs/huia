import { Fragment } from "react";
import { Predicate } from "effect";
import type { ReactNode } from "react";
import { richTextContentClass } from "@/components/rich-text/rich-text-content";
import type { RichTextContent } from "@/components/rich-text/rich-text-content";
import { cn } from "@/lib/utils";
import { safePublicLinkHref } from "@/shared/rich-text-links";
import type { RichTextAttrValue } from "@/shared/rich-text-links";

type RichTextNode = NonNullable<RichTextContent["content"]>[number];

/** Read-only React renderer for `RichTextContent` documents that sanitises link `href`s via `safePublicLinkHref` and returns `null` when `content` is `undefined`. */
export function RichTextRenderer({ content }: { content?: RichTextContent }) {
  if (!content) return null;

  return (
    <div className={cn("max-w-none", richTextContentClass)}>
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
      return <Fragment key={key}>{children}</Fragment>;
  }
}

function orderedListStart(start: RichTextAttrValue): number | undefined {
  return Predicate.isNumber(start) && Number.isInteger(start) && start >= 2 ? start : undefined;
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

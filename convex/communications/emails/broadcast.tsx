import { Fragment } from "react";
import type { ReactNode } from "react";
import { Heading, Link, render, Text } from "react-email";
import { z } from "zod";
import type { EmailBrand } from "@/convex/lib/emailBrand";
import type { RichTextContent, RichTextNode } from "@/shared/rich-text";
import { EmailLayout, FooterText, Paragraph } from "@/convex/communications/emails/layout";
import { safeAbsoluteLinkHref } from "@/shared/rich-text-links";
import type { RichTextAttrValue } from "@/shared/rich-text-links";
import { interpolate } from "@/shared/template-variables";

interface BroadcastEmailProps {
  subject: string;
  body: RichTextContent;
  vars: Record<string, string>;
  brand: EmailBrand;
  eventName: string;
}

type KeyedNode = {
  id: string;
  node: RichTextNode;
  isFirst: boolean;
  isLast: boolean;
};

const orderedListStartSchema = z.number().int().min(2);

function orderedListStart(value: RichTextAttrValue): number | undefined {
  const parsed = orderedListStartSchema.safeParse(value);

  return parsed.success ? parsed.data : undefined;
}

function toKeyedNodes(nodes: readonly RichTextNode[] | undefined, prefix: string): KeyedNode[] {
  if (!nodes || nodes.length === 0) return [];

  return nodes.map((node, position) => ({
    id: `${prefix}.${node.type}.${position}`,
    node,
    isFirst: position === 0,
    isLast: position === nodes.length - 1,
  }));
}

function renderMarks(node: RichTextNode, vars: Record<string, string>): ReactNode {
  let content: ReactNode = interpolate(node.text ?? "", vars);

  for (const mark of node.marks ?? []) {
    if (mark.type === "bold") content = <strong>{content}</strong>;

    if (mark.type === "italic") content = <em>{content}</em>;

    if (mark.type === "link") {
      const href = safeAbsoluteLinkHref(mark.attrs?.href);

      if (href) {
        content = (
          <Link href={href} className="text-foreground underline">
            {content}
          </Link>
        );
      }
    }
  }

  return content;
}

function renderInlineNodes(
  nodes: readonly RichTextNode[] | undefined,
  vars: Record<string, string>,
  prefix: string,
): ReactNode[] | null {
  const keyed = toKeyedNodes(nodes, prefix);

  if (keyed.length === 0) return null;

  return keyed.map(({ id, node }) => {
    if (node.type === "text") {
      return <Fragment key={id}>{renderMarks(node, vars)}</Fragment>;
    }

    if (node.type === "hardBreak") {
      return <br key={id} />;
    }

    return <Fragment key={id}>{renderInlineNodes(node.content, vars, id)}</Fragment>;
  });
}

function renderListItem(item: KeyedNode, vars: Record<string, string>): ReactNode {
  const children = toKeyedNodes(item.node.content, item.id);

  return (
    <li key={item.id} className="mb-1">
      {children.map((child) => {
        if (child.node.type === "paragraph") {
          const inline = renderInlineNodes(child.node.content, vars, child.id);
          const margin = child.isLast ? "mb-0" : "mb-1";

          return (
            <Text key={child.id} className={`m-0 ${margin} text-base text-foreground`}>
              {inline ?? "\u00A0"}
            </Text>
          );
        }

        return renderBlockNode(child, vars, false);
      })}
    </li>
  );
}

function renderBlockNode(
  item: KeyedNode,
  vars: Record<string, string>,
  isFirstBlock: boolean,
): ReactNode {
  const { id, node } = item;

  switch (node.type) {
    case "paragraph": {
      const inline = renderInlineNodes(node.content, vars, id);

      return <Paragraph key={id}>{inline ?? "\u00A0"}</Paragraph>;
    }

    case "heading": {
      const inline = renderInlineNodes(node.content, vars, id);
      const topMargin = isFirstBlock ? "" : "mt-5";

      if (node.attrs?.level === 2) {
        return (
          <Heading
            key={id}
            as="h2"
            className={`m-0 ${topMargin} mb-2 text-lg font-semibold text-foreground`}
          >
            {inline}
          </Heading>
        );
      }

      return (
        <Heading
          key={id}
          as="h3"
          className={`m-0 ${topMargin} mb-2 text-base font-semibold text-foreground`}
        >
          {inline}
        </Heading>
      );
    }

    case "bulletList":
      return (
        <ul key={id} className="m-0 mb-3 pl-5 text-base text-foreground">
          {toKeyedNodes(node.content, id).map((child) => renderListItem(child, vars))}
        </ul>
      );

    case "orderedList":
      return (
        <ol
          key={id}
          start={orderedListStart(node.attrs?.start)}
          className="m-0 mb-3 pl-5 text-base text-foreground"
        >
          {toKeyedNodes(node.content, id).map((child) => renderListItem(child, vars))}
        </ol>
      );

    case "text":
      return <Fragment key={id}>{renderMarks(node, vars)}</Fragment>;

    case "hardBreak":
      return <br key={id} />;

    default:
      return (
        <Fragment key={id}>
          {toKeyedNodes(node.content, id).map((child) =>
            renderBlockNode(child, vars, isFirstBlock && child.isFirst),
          )}
        </Fragment>
      );
  }
}

function BroadcastEmail({ subject, body, vars, brand, eventName }: BroadcastEmailProps) {
  const blocks = toKeyedNodes(body.content, "doc");

  return (
    <EmailLayout
      brand={brand}
      preview={subject}
      footer={
        <FooterText>
          You&apos;re receiving this because you registered for {eventName} with {brand.name}.
        </FooterText>
      }
    >
      {blocks.map((block) => renderBlockNode(block, vars, block.isFirst))}
    </EmailLayout>
  );
}

/** Render a Campaign rich-text body into HTML using `vars` for variable interpolation and Organisation branding. */
export function renderBroadcastEmail(props: BroadcastEmailProps): Promise<string> {
  return render(<BroadcastEmail {...props} />);
}

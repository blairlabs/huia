import { z } from "zod";
import type { RichTextNode } from "@/convex/lib/richText";

/** A raw rich-text attribute value before narrowing, including `undefined` when the attribute is absent. */
export type RichTextAttrValue = NonNullable<RichTextNode["attrs"]>[string] | undefined;

const ALLOWED_ABSOLUTE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
const stringSchema = z.string();

/** Normalises an absolute HTTP, HTTPS, or mailto link and returns `null` for other values. */
export function safeAbsoluteLinkHref(href: RichTextAttrValue): string | null {
  const parsed = stringSchema.safeParse(href);

  if (!parsed.success) return null;

  const trimmed = parsed.data.trim();

  if (!trimmed || /[\s\\]/.test(trimmed)) return null;

  try {
    const url = new URL(trimmed);

    return ALLOWED_ABSOLUTE_PROTOCOLS.has(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** Accepts root-relative paths for public rich text in addition to safe absolute links, but rejects protocol-relative URLs. */
export function safePublicLinkHref(href: RichTextAttrValue): string | null {
  const parsed = stringSchema.safeParse(href);

  if (!parsed.success) return null;

  const trimmed = parsed.data.trim();

  if (!trimmed || /[\s\\]/.test(trimmed)) return null;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;

  return safeAbsoluteLinkHref(trimmed);
}

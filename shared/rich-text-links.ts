import { z } from "zod";
import type { RichTextNode } from "@/convex/lib/richText";

export type RichTextAttrValue = NonNullable<RichTextNode["attrs"]>[string] | undefined;

const ALLOWED_ABSOLUTE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);
const stringSchema = z.string();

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

export function safePublicLinkHref(href: RichTextAttrValue): string | null {
  const parsed = stringSchema.safeParse(href);

  if (!parsed.success) return null;

  const trimmed = parsed.data.trim();

  if (!trimmed || /[\s\\]/.test(trimmed)) return null;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;

  return safeAbsoluteLinkHref(trimmed);
}

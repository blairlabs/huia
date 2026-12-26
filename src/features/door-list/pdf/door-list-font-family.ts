import { badgeFontFamiliesPdf } from "@/features/badges/badge-font-css";

const LATIN_FONT_FAMILY = "Geist";
const FALLBACK_FONT_FAMILIES = badgeFontFamiliesPdf(LATIN_FONT_FAMILY);
const ASCII_TEXT = /^[\n\u0020-\u007E]*$/u;

/**
 * Returns the font stack for one string. Plain ASCII, including the line
 * breaks that wrapping inserts, renders in Geist alone, which has every ASCII
 * glyph; anything else gets the fallback stack. react-pdf queues a font load
 * per family for every text node, so giving the stack to every node overflows
 * `Promise.all` once a door list reaches about 10,000 participants.
 */
export function doorListFontFamily(text: string): string | string[] {
  return ASCII_TEXT.test(text) ? LATIN_FONT_FAMILY : FALLBACK_FONT_FAMILIES;
}

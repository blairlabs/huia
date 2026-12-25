/** Fixed locale for display formatting and collation, independent of browser preferences. */
export const APP_LOCALE = "en-NZ";

const graphemeSegmenter = new Intl.Segmenter(APP_LOCALE, { granularity: "grapheme" });

/** Splits `text` into user-perceived grapheme clusters using `APP_LOCALE`. */
export function splitGraphemes(text: string): string[] {
  return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
}

/** Fixed locale for display formatting and collation, independent of browser preferences. */
export const APP_LOCALE = "en-NZ";

/** Built on first use so importing this module from Convex constructs no `Intl.Segmenter`. */
let graphemeSegmenter: Intl.Segmenter | undefined;

/** Splits `text` into user-perceived grapheme clusters using `APP_LOCALE`. */
export function splitGraphemes(text: string): string[] {
  graphemeSegmenter ??= new Intl.Segmenter(APP_LOCALE, { granularity: "grapheme" });

  return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
}

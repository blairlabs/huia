import {
  BADGE_CJK_FONTS,
  BADGE_CJK_FONT_FAMILIES,
  BADGE_FONTS,
  badgeLatinExtendedFontFamily,
  type BadgeFontSources,
} from "@/components/dashboard/printables/badge-font-assets";

/** Code points in the Latin Extended subset: macrons, most diacritics, and the
 * punctuation the basic Latin face omits. */
const BADGE_LATIN_EXTENDED_UNICODE_RANGE =
  "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF";

function fontFaceRule({
  family,
  src,
  fontWeight,
  unicodeRange,
}: {
  family: string;
  src: string;
  fontWeight: string;
  unicodeRange?: string;
}): string {
  const unicodeRangeRule = unicodeRange ? `  unicode-range: ${unicodeRange};\n` : "";

  return `@font-face {
  font-family: "${family}";
  src: url("${src}") format("woff");
  font-weight: ${fontWeight};
  font-style: normal;
  font-display: swap;
${unicodeRangeRule}}`;
}

function fontFaceRules({
  family,
  weights,
  unicodeRange,
}: {
  family: string;
  weights: BadgeFontSources;
  unicodeRange?: string;
}): string {
  return Object.entries(weights)
    .map(([fontWeight, src]) => fontFaceRule({ family, src, fontWeight, unicodeRange }))
    .join("\n");
}

/** CSS @font-face rules for badge preview (must live inside SVG foreignObject).
 * Each Latin family carries a second rule scoped to the Latin Extended range, so
 * the browser composes both subsets and macrons keep the selected typeface.
 * Built once at module load so preview re-renders reuse the same string. */
export const BADGE_FONT_FACE_CSS = [
  ...BADGE_FONTS.flatMap((font) => [
    fontFaceRules({ family: font.family, weights: font.weights }),
    fontFaceRules({
      family: font.family,
      weights: font.latinExtendedWeights,
      unicodeRange: BADGE_LATIN_EXTENDED_UNICODE_RANGE,
    }),
  ]),
  ...BADGE_CJK_FONTS.map((font) => fontFaceRules({ family: font.family, weights: font.weights })),
].join("\n");

/** CSS font-family stack with CJK fallbacks for HTML preview. */
export function badgeFontStack(primary: string): string {
  return [
    `"${primary}"`,
    ...BADGE_CJK_FONT_FAMILIES.map((family) => `"${family}"`),
    "sans-serif",
  ].join(", ");
}

/** Font-family fallback list for @react-pdf/renderer Text nodes: the basic Latin face,
 * then the Latin Extended face for macrons, then the CJK faces. */
export function badgeFontFamiliesPdf(primary: string): string[] {
  return [primary, badgeLatinExtendedFontFamily(primary), ...BADGE_CJK_FONT_FAMILIES];
}

import {
  BADGE_FALLBACK_FONTS,
  BADGE_FALLBACK_FONT_FAMILIES,
  BADGE_FONTS,
  badgeLatinExtendedFontFamily,
} from "@/features/badges/badge-font-assets";
import type { BadgeFontSources } from "@/features/badges/badge-font-assets";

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
  src: url("${src}");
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

/**
 * `@font-face` CSS rules for all badge fonts, including latin-extended subsets
 * and fallback families, suitable for embedding in the preview SVG.
 */
export const BADGE_FONT_FACE_CSS = [
  ...BADGE_FONTS.flatMap((font) => [
    fontFaceRules({ family: font.family, weights: font.weights }),
    fontFaceRules({
      family: font.family,
      weights: font.latinExtendedWeights,
      unicodeRange: BADGE_LATIN_EXTENDED_UNICODE_RANGE,
    }),
  ]),
  ...BADGE_FALLBACK_FONTS.map((font) =>
    fontFaceRules({ family: font.family, weights: font.weights }),
  ),
].join("\n");

/**
 * Build a CSS font-family stack: the primary family, then every badge fallback
 * family, then `sans-serif`.
 */
export function badgeFontStack(primary: string): string {
  return [
    `"${primary}"`,
    ...BADGE_FALLBACK_FONT_FAMILIES.map((family) => `"${family}"`),
    "sans-serif",
  ].join(", ");
}

/**
 * Build the PDF font-family fallback list: the primary family, its
 * latin-extended companion, then the badge fallback families.
 */
export function badgeFontFamiliesPdf(primary: string): string[] {
  return [primary, badgeLatinExtendedFontFamily(primary), ...BADGE_FALLBACK_FONT_FAMILIES];
}

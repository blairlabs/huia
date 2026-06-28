import {
  ALL_BADGE_FONTS,
  BADGE_CJK_FONT_FAMILIES,
  type BadgeFontDefinition,
} from "@/components/dashboard/printables/badge-font-assets";

function fontFaceRules(font: BadgeFontDefinition): string {
  return Object.entries(font.weights)
    .map(
      ([fontWeight, src]) => `@font-face {
  font-family: "${font.family}";
  src: url("${src}") format("woff");
  font-weight: ${fontWeight};
  font-style: normal;
  font-display: swap;
}`,
    )
    .join("\n");
}

/** CSS @font-face rules for badge preview (must live inside SVG foreignObject). */
export function buildBadgeFontFaceCss(): string {
  return ALL_BADGE_FONTS.map(fontFaceRules).join("\n");
}

/** CSS font-family stack with CJK fallbacks for HTML preview. */
export function badgeFontStack(primary: string): string {
  return [
    `"${primary}"`,
    ...BADGE_CJK_FONT_FAMILIES.map((family) => `"${family}"`),
    "sans-serif",
  ].join(", ");
}

/** Font-family fallback list for @react-pdf/renderer Text nodes. */
export function badgeFontFamiliesPdf(primary: string): string[] {
  return [primary, ...BADGE_CJK_FONT_FAMILIES];
}

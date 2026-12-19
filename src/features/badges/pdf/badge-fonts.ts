import { Font } from "@react-pdf/renderer";
import {
  BADGE_FALLBACK_FONTS,
  BADGE_FONTS,
  badgeLatinExtendedFontFamily,
} from "@/features/badges/badge-font-assets";
import type { BadgeFontSources } from "@/features/badges/badge-font-assets";

let registered = false;

function registeredFontSources(weights: BadgeFontSources) {
  return Object.entries(weights).map(([fontWeight, src]) => ({
    src,
    fontWeight: Number(fontWeight),
  }));
}

function registerFontFamily(family: string, weights: BadgeFontSources) {
  Font.register({ family, fonts: registeredFontSources(weights) });
}

/**
 * Registers all badge PDF fonts and disables hyphenation once per runtime; later calls do nothing.
 */
export function registerBadgeFonts() {
  if (registered) return;
  registered = true;

  for (const font of BADGE_FONTS) {
    registerFontFamily(font.family, font.weights);
    registerFontFamily(badgeLatinExtendedFontFamily(font.family), font.latinExtendedWeights);
  }

  for (const font of BADGE_FALLBACK_FONTS) {
    registerFontFamily(font.family, font.weights);
  }

  Font.registerHyphenationCallback((word) => [word]);
}

import { Font } from "@react-pdf/renderer";
import {
  BADGE_CJK_FONTS,
  BADGE_FONTS,
  badgeLatinExtendedFontFamily,
  type BadgeFontSources,
} from "@/components/dashboard/printables/badge-font-assets";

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

export function registerBadgeFonts() {
  if (registered) return;
  registered = true;

  for (const font of BADGE_FONTS) {
    registerFontFamily(font.family, font.weights);
    registerFontFamily(badgeLatinExtendedFontFamily(font.family), font.latinExtendedWeights);
  }

  for (const font of BADGE_CJK_FONTS) {
    registerFontFamily(font.family, font.weights);
  }

  Font.registerHyphenationCallback((word) => [word]);
}

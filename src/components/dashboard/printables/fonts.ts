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

// Register embedded fonts so the generated PDF never depends on fonts installed in
// the user's browser/OS — this keeps output identical across Firefox, Chromium, etc.
// Each Latin family also registers its Latin Extended subset, because the basic Latin
// files omit macrons and react-pdf has no OS fallback to reach for.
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

  // Names should never be hyphen-broken across lines on a badge.
  Font.registerHyphenationCallback((word) => [word]);
}

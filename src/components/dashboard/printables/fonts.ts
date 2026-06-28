import { Font } from "@react-pdf/renderer";
import { BADGE_FONTS } from "./badge-font-assets";

let registered = false;

// Register embedded fonts so the generated PDF never depends on fonts installed in
// the user's browser/OS — this keeps output identical across Firefox, Chromium, etc.
export function registerBadgeFonts() {
  if (registered) return;
  registered = true;
  for (const font of BADGE_FONTS) {
    Font.register({
      family: font.family,
      fonts: Object.entries(font.weights).map(([fontWeight, src]) => ({
        src,
        fontWeight: Number(fontWeight),
      })),
    });
  }
  // Names should never be hyphen-broken across lines on a badge.
  Font.registerHyphenationCallback((word) => [word]);
}

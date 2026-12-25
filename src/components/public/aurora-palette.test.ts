import { describe, expect, it } from "vite-plus/test";
import { silkVeilPalette } from "@/components/public/aurora-palette";
import type { NormalizedRgb } from "@/components/public/aurora-palette";
import { oklchToSrgb, rgbToHex, rgbToOklch } from "@/lib/color";
import { deriveDarkAccent } from "@/lib/org-accent";
import { contrastRatio, hexToRgb } from "@/shared/color";

const DARK_BASE: NormalizedRgb = [22 / 255, 22 / 255, 22 / 255];
const LIGHT_BASE: NormalizedRgb = [1, 1, 1];
const DARK_FG = rgbToHexFromNormalized(oklchToSrgb({ l: 0.97, c: 0, h: 0 }));
const LIGHT_FG = rgbToHexFromNormalized(oklchToSrgb({ l: 0.269, c: 0, h: 0 }));

const DARK_MUTED = rgbToHexFromNormalized(
  oklchToSrgb({ l: 0.97 * 0.75 + rgbToOklch(DARK_BASE).l * 0.25, c: 0, h: 0 }),
);

const LIGHT_MUTED = rgbToHexFromNormalized(oklchToSrgb({ l: 0.269 * 0.75 + 0.25, c: 0, h: 0 }));

const MIN_BODY_CONTRAST = 7;
const MIN_MUTED_CONTRAST = 4.5;

const SAMPLE_BRAND_HEXES = [
  "#000000",
  "#ffffff",
  "#808080",
  "#ff0000",
  "#f59e0b",
  "#ffff00",
  "#00ff00",
  "#14532d",
  "#0e7490",
  "#00ffff",
  "#0000ff",
  "#1e1b4b",
  "#a83b92",
  "#ff00ff",
  "#fef08a",
];

function rgbToHexFromNormalized([r, g, b]: NormalizedRgb): string {
  return rgbToHex({ r: r * 255, g: g * 255, b: b * 255 });
}

function hexToNormalized(hex: string): NormalizedRgb {
  const { r, g, b } = hexToRgb(hex);

  return [r / 255, g / 255, b / 255];
}

function mixRgb(a: NormalizedRgb, b: NormalizedRgb, weight: number): NormalizedRgb {
  return [
    a[0] + (b[0] - a[0]) * weight,
    a[1] + (b[1] - a[1]) * weight,
    a[2] + (b[2] - a[2]) * weight,
  ];
}

describe("silkVeilPalette", () => {
  it.each([
    { mode: "dark", base: DARK_BASE, fg: DARK_FG, muted: DARK_MUTED },
    { mode: "light", base: LIGHT_BASE, fg: LIGHT_FG, muted: LIGHT_MUTED },
  ] as const)(
    "maintains accessible foreground and muted text contrast across all 360 hues in $mode mode",
    ({ base, fg, muted }) => {
      let lowestBody = Infinity;
      let lowestMuted = Infinity;

      for (let hue = 0; hue < 360; hue += 1) {
        for (const chroma of [0, 0.06, 0.15, 0.25, 0.35]) {
          const accent = oklchToSrgb({ l: 0.62, c: chroma, h: hue });
          const palette = silkVeilPalette(accent, base);

          for (const tint of [palette.tintA, palette.tintB, palette.tintC]) {
            const peakHex = rgbToHexFromNormalized(mixRgb(base, tint, palette.strength));

            lowestBody = Math.min(lowestBody, contrastRatio(fg, peakHex));
            lowestMuted = Math.min(lowestMuted, contrastRatio(muted, peakHex));
          }
        }
      }

      expect(lowestBody).toBeGreaterThanOrEqual(MIN_BODY_CONTRAST);
      expect(lowestMuted).toBeGreaterThanOrEqual(MIN_MUTED_CONTRAST);
    },
  );

  it.each(SAMPLE_BRAND_HEXES)(
    "preserves contrast for brand colour %s in both light and dark modes",
    (hex) => {
      const lightPalette = silkVeilPalette(hexToNormalized(hex), LIGHT_BASE);
      const darkAccent = deriveDarkAccent(hex).color;
      const darkPalette = silkVeilPalette(hexToNormalized(darkAccent), DARK_BASE);

      for (const tint of [lightPalette.tintA, lightPalette.tintB, lightPalette.tintC]) {
        const peakHex = rgbToHexFromNormalized(mixRgb(LIGHT_BASE, tint, lightPalette.strength));

        expect(contrastRatio(LIGHT_FG, peakHex)).toBeGreaterThanOrEqual(MIN_BODY_CONTRAST);
        expect(contrastRatio(LIGHT_MUTED, peakHex)).toBeGreaterThanOrEqual(MIN_MUTED_CONTRAST);
      }

      for (const tint of [darkPalette.tintA, darkPalette.tintB, darkPalette.tintC]) {
        const peakHex = rgbToHexFromNormalized(mixRgb(DARK_BASE, tint, darkPalette.strength));

        expect(contrastRatio(DARK_FG, peakHex)).toBeGreaterThanOrEqual(MIN_BODY_CONTRAST);
        expect(contrastRatio(DARK_MUTED, peakHex)).toBeGreaterThanOrEqual(MIN_MUTED_CONTRAST);
      }
    },
  );

  it("keeps achromatic org accents neutral without adding hue cast", () => {
    for (const base of [DARK_BASE, LIGHT_BASE]) {
      const palette = silkVeilPalette([0.5, 0.5, 0.5], base);

      for (const tint of [palette.tintA, palette.tintB, palette.tintC]) {
        expect(Math.max(...tint) - Math.min(...tint)).toBeLessThanOrEqual(1 / 255);
      }
    }
  });
});

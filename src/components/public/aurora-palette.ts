import { oklchToSrgb, rgbToOklch } from "@/lib/color";

/** RGB colour tuple with each channel normalised to the `[0, 1]` range. */
export type NormalizedRgb = [number, number, number];

/** Three RGB silk-veil tint colours and blend `strength` passed to the aurora fragment shader. */
export type SilkVeilPalette = {
  tintA: NormalizedRgb;
  tintB: NormalizedRgb;
  tintC: NormalizedRgb;
  strength: number;
};

type SilkStop = {
  l: number;
  cScale: number;
  hShift: number;
};

type SilkToneConfig = {
  strength: number;
  maxChroma: number;
  a: SilkStop;
  b: SilkStop;
  c: SilkStop;
};

const SILK_TONES: Record<"light" | "dark", SilkToneConfig> = {
  light: {
    strength: 0.62,
    maxChroma: 0.085,
    a: { l: 0.89, cScale: 0.52, hShift: 0 },
    b: { l: 0.92, cScale: 0.45, hShift: 28 },
    c: { l: 0.93, cScale: 0.38, hShift: -20 },
  },
  dark: {
    strength: 0.56,
    maxChroma: 0.16,
    a: { l: 0.34, cScale: 0.98, hShift: 0 },
    b: { l: 0.4, cScale: 1.02, hShift: 26 },
    c: { l: 0.28, cScale: 0.82, hShift: -22 },
  },
};

/** Derive light- or dark-mode `SilkVeilPalette` sRGB tints, computed in OKLCH, from normalised `accent` and `base` RGB colours (selecting light tones when `base` OKLCH lightness > 0.5). */
export function silkVeilPalette(accent: NormalizedRgb, base: NormalizedRgb): SilkVeilPalette {
  const accentTone = rgbToOklch(accent);
  const tone = rgbToOklch(base).l > 0.5 ? SILK_TONES.light : SILK_TONES.dark;

  const toTint = (stop: SilkStop): NormalizedRgb =>
    oklchToSrgb({
      l: stop.l,
      c: Math.min(accentTone.c * stop.cScale, tone.maxChroma),
      h: accentTone.h + stop.hShift,
    });

  return {
    tintA: toTint(tone.a),
    tintB: toTint(tone.b),
    tintC: toTint(tone.c),
    strength: tone.strength,
  };
}

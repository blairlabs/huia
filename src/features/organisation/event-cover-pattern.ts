import { hexToOklch } from "@/lib/color";

export const EVENT_COVER_WIDTH = 320;
export const EVENT_COVER_HEIGHT = 180;

const FAMILIES = ["arcs", "crosses", "brick", "waves"] as const;

export type EventCoverFamily = (typeof FAMILIES)[number];

const FAMILY_TILES: Record<
  EventCoverFamily,
  { path: string; tileWidth: number; tileHeight: number }
> = {
  arcs: {
    path: "M34 22.5A14 14 0 1 1 6 22.5A14 14 0 1 1 34 22.5M27 22.5A7 7 0 1 1 13 22.5A7 7 0 1 1 27 22.5",
    tileWidth: 40,
    tileHeight: 45,
  },
  crosses: {
    path: "M20 10.5V34.5M8 22.5H32",
    tileWidth: 40,
    tileHeight: 45,
  },
  brick: {
    path: "M8 4H72A3 3 0 0 1 75 7V15.5A3 3 0 0 1 72 18.5H8A3 3 0 0 1 5 15.5V7A3 3 0 0 1 8 4ZM8 26.5H34A3 3 0 0 1 37 29.5V39A3 3 0 0 1 34 41H8A3 3 0 0 1 5 39V29.5A3 3 0 0 1 8 26.5ZM46 26.5H72A3 3 0 0 1 75 29.5V39A3 3 0 0 1 72 41H46A3 3 0 0 1 43 39V29.5A3 3 0 0 1 46 26.5Z",
    tileWidth: 80,
    tileHeight: 45,
  },
  waves: {
    path: "M0 11.25C10 6.25 30 16.25 40 11.25M0 33.75C10 28.75 30 38.75 40 33.75",
    tileWidth: 40,
    tileHeight: 45,
  },
};

export type EventCoverPattern = {
  family: EventCoverFamily;
  path: string;
  stroke: string;
  strokeOpacity: number;
  tileWidth: number;
  tileHeight: number;
};

const STROKE_LIGHTNESS = 0.62;
const MAX_STROKE_CHROMA = 0.085;
const HUE_SHIFT_STEPS = [-18, -9, 0, 9, 18] as const;
const STROKE_OPACITIES = [0.24, 0.3, 0.36] as const;

function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;

  for (let index = 0; index < seed.length; index++) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return hash >>> 0;
}

function coverStroke(accentColor: string | null | undefined, hueShift: number): string {
  if (!accentColor) return `oklch(${STROKE_LIGHTNESS} 0 0)`;

  const accent = hexToOklch(accentColor);
  const chroma = Math.min(accent.c * 0.5, MAX_STROKE_CHROMA);
  const hue = (accent.h + hueShift + 360) % 360;

  return `oklch(${STROKE_LIGHTNESS} ${chroma.toFixed(3)} ${hue.toFixed(1)})`;
}

export function eventCoverPattern(seed: string, accentColor?: string | null): EventCoverPattern {
  const hash = hashSeed(seed);
  const family = FAMILIES[hash % FAMILIES.length];
  const hueShift = HUE_SHIFT_STEPS[(hash >>> 3) % HUE_SHIFT_STEPS.length];

  return {
    family,
    ...FAMILY_TILES[family],
    stroke: coverStroke(accentColor, hueShift),
    strokeOpacity: STROKE_OPACITIES[(hash >>> 7) % STROKE_OPACITIES.length],
  };
}

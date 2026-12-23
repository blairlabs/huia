import { hexToOklch } from "@/lib/color";
import { shouldNeverHappen } from "@/shared/defects";

/** Width in SVG user units of the generated Event cover artwork. */
export const EVENT_COVER_WIDTH = 320;

/** Height in SVG user units of the generated Event cover artwork. */
export const EVENT_COVER_HEIGHT = 180;

const FAMILIES = ["arcs", "crosses", "brick", "waves"] as const;

/** Identifier for one of the repeating motifs used on generated Event covers. */
export type EventCoverFamily = (typeof FAMILIES)[number];

type Point = { x: number; y: number };

type Motif = {
  path: string;
  source: Point;
  tile: Point;
  centre: Point;
};

const FAMILY_MOTIFS: Record<EventCoverFamily, Motif> = {
  arcs: {
    path: "M28 0A28 28 0 0 1 0 28M28 0A28 28 0 0 0 56 28M0 28A28 28 0 0 1 28 56M56 28A28 28 0 0 0 28 56",
    source: { x: 56, y: 56 },
    tile: { x: 64, y: 64 },
    centre: { x: 28, y: 28 },
  },
  crosses: {
    path: "M20 10V30M10 20H30M0 0V8M0 0H8M40 0V8M40 0H32M0 40V32M0 40H8M40 40V32M40 40H32",
    source: { x: 40, y: 40 },
    tile: { x: 40, y: 36 },
    centre: { x: 20, y: 0 },
  },
  brick: {
    path: "M5 2H75A3 3 0 0 1 78 5V15A3 3 0 0 1 75 18H5A3 3 0 0 1 2 15V5A3 3 0 0 1 5 2ZM5 22H35A3 3 0 0 1 38 25V35A3 3 0 0 1 35 38H5A3 3 0 0 1 2 35V25A3 3 0 0 1 5 22ZM45 22H75A3 3 0 0 1 78 25V35A3 3 0 0 1 75 38H45A3 3 0 0 1 42 35V25A3 3 0 0 1 45 22Z",
    source: { x: 80, y: 40 },
    tile: { x: 80, y: 36 },
    centre: { x: 40, y: 30 },
  },
  waves: {
    path: "M0 12C10 4 30 20 40 12M0 28C10 20 30 36 40 28",
    source: { x: 40, y: 40 },
    tile: { x: 40, y: 36 },
    centre: { x: 20, y: 0 },
  },
};

/** SVG pattern geometry and stroke styling used to draw a generated Event cover. */
export type EventCoverPattern = {
  family: EventCoverFamily;
  path: string;
  stroke: string;
  strokeOpacity: number;
  tileWidth: number;
  tileHeight: number;
  scaleX: number;
  scaleY: number;
  offsetX: number;
  offsetY: number;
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

function centredPhase(extent: number, tile: number, centre: number, source: number): number {
  const phase = (extent / 2 - (centre * tile) / source) % tile;

  return phase < 0 ? phase + tile : phase;
}

/** Deterministically derives a cover pattern from the seed, tinting the stroke with the optional accent colour and using neutral grey when absent. */
export function eventCoverPattern(seed: string, accentColor?: string | null): EventCoverPattern {
  const hash = hashSeed(seed);
  const family = FAMILIES[hash % FAMILIES.length];
  const hueShift = HUE_SHIFT_STEPS[(hash >>> 3) % HUE_SHIFT_STEPS.length];
  const strokeOpacity = STROKE_OPACITIES[(hash >>> 7) % STROKE_OPACITIES.length];

  if (family === undefined || hueShift === undefined || strokeOpacity === undefined) {
    return shouldNeverHappen("Expected a cover option for every hash");
  }

  const { path, source, tile, centre } = FAMILY_MOTIFS[family];

  return {
    family,
    path,
    tileWidth: tile.x,
    tileHeight: tile.y,
    scaleX: tile.x / source.x,
    scaleY: tile.y / source.y,
    offsetX: centredPhase(EVENT_COVER_WIDTH, tile.x, centre.x, source.x),
    offsetY: centredPhase(EVENT_COVER_HEIGHT, tile.y, centre.y, source.y),
    stroke: coverStroke(accentColor, hueShift),
    strokeOpacity,
  };
}

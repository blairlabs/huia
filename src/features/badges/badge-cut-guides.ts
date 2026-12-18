import type { Rect } from "@/features/badges/badge-layout";
import { CUT_GUIDE_STROKE_MM, mmToPt } from "@/shared/badge-geometry";

/** Stroke width of sheet cut guides in PostScript points. */
export const CUT_GUIDE_STROKE_PT = mmToPt(CUT_GUIDE_STROKE_MM);

/** Hex colour used for sheet cut guide lines. */
export const RING_COLOR_HEX = "#a1a1a1";

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Build an SVG path outlining a rectangle in points, with coordinates rounded
 * to three decimal places.
 */
export function rectPath(rect: Rect): string {
  const left = round(rect.x);
  const top = round(rect.y);
  const right = round(rect.x + rect.width);
  const bottom = round(rect.y + rect.height);

  return `M${left} ${top}H${right}V${bottom}H${left}Z`;
}

/**
 * Build one SVG path containing the cut guide outlines for every badge on a
 * sheet.
 */
export function cutGuidePath(badges: Rect[]): string {
  return badges.map(rectPath).join("");
}

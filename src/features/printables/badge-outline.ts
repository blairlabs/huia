import { CUT_GUIDE_STROKE_MM, mmToPt } from "@/shared/badge-geometry";

export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export const CUT_GUIDE_STROKE_PT = mmToPt(CUT_GUIDE_STROKE_MM);

export const RING_COLOR_HEX = "#a1a1a1";

export const CUT_GUIDE_COLOR = RING_COLOR_HEX;

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function rectPath(rect: Rect): string {
  const left = round(rect.x);
  const top = round(rect.y);
  const right = round(rect.x + rect.width);
  const bottom = round(rect.y + rect.height);

  return `M${left} ${top}H${right}V${bottom}H${left}Z`;
}

export function cutGuidePath(badges: Rect[]): string {
  return badges.map(rectPath).join("");
}

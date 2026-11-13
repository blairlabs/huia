import { CUT_GUIDE_STROKE_MM, mmToPt } from "@/shared/badge-geometry";

export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

const KAPPA = (4 * (Math.SQRT2 - 1)) / 3;

export const CUT_GUIDE_STROKE_PT = mmToPt(CUT_GUIDE_STROKE_MM);

export const RING_COLOR_HEX = "#a1a1a1";

export const CUT_GUIDE_COLOR = RING_COLOR_HEX;

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function roundedRectPath(rect: Rect, radius: number): string {
  const { x, y, width, height } = rect;
  const r = Math.min(Math.max(0, radius), width / 2, height / 2);
  const c = r * (1 - KAPPA);
  const right = x + width;
  const bottom = y + height;

  if (r === 0) {
    return `M${round(x)} ${round(y)}H${round(right)}V${round(bottom)}H${round(x)}Z`;
  }

  return [
    `M${round(x + r)} ${round(y)}`,
    `H${round(right - r)}`,
    `C${round(right - c)} ${round(y)} ${round(right)} ${round(y + c)} ${round(right)} ${round(y + r)}`,
    `V${round(bottom - r)}`,
    `C${round(right)} ${round(bottom - c)} ${round(right - c)} ${round(bottom)} ${round(right - r)} ${round(bottom)}`,
    `H${round(x + r)}`,
    `C${round(x + c)} ${round(bottom)} ${round(x)} ${round(bottom - c)} ${round(x)} ${round(bottom - r)}`,
    `V${round(y + r)}`,
    `C${round(x)} ${round(y + c)} ${round(x + c)} ${round(y)} ${round(x + r)} ${round(y)}`,
    "Z",
  ].join("");
}

export function cutGuidePath(badges: Rect[], radius: number): string {
  return badges.map((badge) => roundedRectPath(badge, radius)).join("");
}

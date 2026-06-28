import { finiteNumber, roundedRectPath } from "@/components/dashboard/printables/rounded-rect-path";

export function exteriorCutGuidePath(
  width: number,
  height: number,
  radius: number,
  strokeWidth: number,
): string {
  const safeWidth = finiteNumber(width);
  const safeHeight = finiteNumber(height);
  const safeRadius = finiteNumber(radius);
  const safeStrokeWidth = finiteNumber(strokeWidth);
  const offset = Math.max(0, safeStrokeWidth / 2);

  return roundedRectPath(
    -offset,
    -offset,
    safeWidth + offset * 2,
    safeHeight + offset * 2,
    safeRadius + offset,
  );
}

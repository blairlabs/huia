import { finiteNumber, roundedRectPath } from "@/components/dashboard/printables/rounded-rect-path";

export function expandedSmoothRectPath(
  width: number,
  height: number,
  radius: number,
  expansion: number,
): string {
  const safeWidth = finiteNumber(width);
  const safeHeight = finiteNumber(height);
  const safeRadius = finiteNumber(radius);
  const safeExpansion = Math.max(0, finiteNumber(expansion));

  return roundedRectPath(
    -safeExpansion,
    -safeExpansion,
    safeWidth + safeExpansion * 2,
    safeHeight + safeExpansion * 2,
    safeRadius + safeExpansion,
  );
}

export function smoothRectPath(width: number, height: number, radius: number, inset = 0): string {
  const safeWidth = finiteNumber(width);
  const safeHeight = finiteNumber(height);
  const safeRadius = finiteNumber(radius);
  const safeInset = finiteNumber(inset);
  const x = Math.max(0, safeInset);
  const y = Math.max(0, safeInset);
  const w = Math.max(0, safeWidth - x * 2);
  const h = Math.max(0, safeHeight - y * 2);
  const r = Math.min(Math.max(0, safeRadius), w / 2, h / 2);

  return roundedRectPath(x, y, w, h, r);
}

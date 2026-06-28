function roundedRectPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): string {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const r = Math.min(Math.max(0, radius), w / 2, h / 2);

  if (r <= 0) {
    return [`M ${x} ${y}`, `L ${x + w} ${y}`, `L ${x + w} ${y + h}`, `L ${x} ${y + h}`, "Z"].join(
      " ",
    );
  }

  const c = r * 0.45;
  return [
    `M ${x + r} ${y}`,
    `L ${x + w - r} ${y}`,
    `C ${x + w - c} ${y} ${x + w} ${y + c} ${x + w} ${y + r}`,
    `L ${x + w} ${y + h - r}`,
    `C ${x + w} ${y + h - c} ${x + w - c} ${y + h} ${x + w - r} ${y + h}`,
    `L ${x + r} ${y + h}`,
    `C ${x + c} ${y + h} ${x} ${y + h - c} ${x} ${y + h - r}`,
    `L ${x} ${y + r}`,
    `C ${x} ${y + c} ${x + c} ${y} ${x + r} ${y}`,
    "Z",
  ].join(" ");
}

export function expandedSmoothRectPath(
  width: number,
  height: number,
  radius: number,
  expansion: number,
): string {
  const safeWidth = Number.isFinite(width) ? width : 0;
  const safeHeight = Number.isFinite(height) ? height : 0;
  const safeRadius = Number.isFinite(radius) ? radius : 0;
  const safeExpansion = Math.max(0, Number.isFinite(expansion) ? expansion : 0);

  return roundedRectPath(
    -safeExpansion,
    -safeExpansion,
    safeWidth + safeExpansion * 2,
    safeHeight + safeExpansion * 2,
    safeRadius + safeExpansion,
  );
}

export function smoothRectPath(width: number, height: number, radius: number, inset = 0): string {
  const safeWidth = Number.isFinite(width) ? width : 0;
  const safeHeight = Number.isFinite(height) ? height : 0;
  const safeRadius = Number.isFinite(radius) ? radius : 0;
  const safeInset = Number.isFinite(inset) ? inset : 0;
  const x = Math.max(0, safeInset);
  const y = Math.max(0, safeInset);
  const w = Math.max(0, safeWidth - x * 2);
  const h = Math.max(0, safeHeight - y * 2);
  const r = Math.min(Math.max(0, safeRadius), w / 2, h / 2);

  return roundedRectPath(x, y, w, h, r);
}

export function exteriorCutGuidePath(
  width: number,
  height: number,
  radius: number,
  strokeWidth: number,
): string {
  const safeWidth = Number.isFinite(width) ? width : 0;
  const safeHeight = Number.isFinite(height) ? height : 0;
  const safeRadius = Number.isFinite(radius) ? radius : 0;
  const safeStrokeWidth = Number.isFinite(strokeWidth) ? strokeWidth : 0;
  const offset = Math.max(0, safeStrokeWidth / 2);

  return roundedRectPath(
    -offset,
    -offset,
    safeWidth + offset * 2,
    safeHeight + offset * 2,
    safeRadius + offset,
  );
}

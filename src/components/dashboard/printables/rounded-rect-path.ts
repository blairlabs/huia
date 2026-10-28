function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

export function roundedRectPath(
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

export function finiteNumber(value: number, fallback = 0): number {
  return finite(value, fallback);
}

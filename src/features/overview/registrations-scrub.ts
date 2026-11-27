export const SCRUB_DURATION_MS = 200;

export const SCRUB_TRANSITION = `transform ${SCRUB_DURATION_MS}ms var(--ease-out)`;

export const SCRUB_MOTION_CLASS =
  "transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none";

export const SCRUB_LAYER_CLASS = `${SCRUB_MOTION_CLASS} motion-safe:will-change-transform`;

export function nearestDayIndex(share: number, count: number): number {
  if (count <= 1) return 0;

  return Math.max(0, Math.min(count - 1, Math.round(share * (count - 1))));
}

export function scrubTransition(reducedMotion: boolean): string {
  return reducedMotion ? "none" : SCRUB_TRANSITION;
}

export function pointToPixels(
  point: readonly [number, number],
  view: { width: number; height: number },
  box: { width: number; height: number },
) {
  return {
    x: view.width === 0 ? 0 : (point[0] / view.width) * box.width,
    y: view.height === 0 ? 0 : (point[1] / view.height) * box.height,
  };
}

export function tooltipAnchorX(x: number, boxWidth: number, inset: number): number {
  if (boxWidth <= 0) return 0;
  const limit = Math.min(inset, boxWidth / 2);

  return Math.min(Math.max(x, limit), boxWidth - limit);
}

export function registrationsLabel(count: number): string {
  return `${count} registration${count === 1 ? "" : "s"}`;
}

export function scrubTooltipText(count: number, dayLabel: string): string {
  return `${registrationsLabel(count)} · ${dayLabel}`;
}

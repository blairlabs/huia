/** Duration of the chart scrub marker transform animation in milliseconds. */
export const SCRUB_DURATION_MS = 200;

/** CSS transition for the scrub marker transform when motion is allowed. */
export const SCRUB_TRANSITION = `transform ${SCRUB_DURATION_MS}ms var(--ease-out)`;

/** Tailwind classes for the chart scrub marker's transform transition, disabled under reduced motion. */
export const SCRUB_MOTION_CLASS =
  "transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none";

/** Tailwind classes adding will-change on motion-safe environments to the scrub marker layer. */
export const SCRUB_LAYER_CLASS = `${SCRUB_MOTION_CLASS} motion-safe:will-change-transform`;

/** Maps a 0–1 share along the chart to the nearest day index, clamped to the series bounds and returning 0 for empty or single-day series. */
export function nearestDayIndex(share: number, count: number): number {
  if (count <= 1) return 0;

  return Math.max(0, Math.min(count - 1, Math.round(share * (count - 1))));
}

/** Returns the marker transform transition, or `none` when reduced motion is requested. */
export function scrubTransition(reducedMotion: boolean): string {
  return reducedMotion ? "none" : SCRUB_TRANSITION;
}

/** Scales a point from the chart's viewBox into container pixels, returning zero for a zero-sized view axis. */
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

/** Clamps a tooltip's x position within an inset of each chart edge, reducing the inset if the box is too narrow. */
export function tooltipAnchorX(x: number, boxWidth: number, inset: number): number {
  if (boxWidth <= 0) return 0;
  const limit = Math.min(inset, boxWidth / 2);

  return Math.min(Math.max(x, limit), boxWidth - limit);
}

/** Formats a registration count with the singular or plural noun. */
export function registrationsLabel(count: number): string {
  return `${count} registration${count === 1 ? "" : "s"}`;
}

/** Formats the scrub tooltip as the registration count followed by the day label, separated by a middle dot. */
export function scrubTooltipText(count: number, dayLabel: string): string {
  return `${registrationsLabel(count)} · ${dayLabel}`;
}

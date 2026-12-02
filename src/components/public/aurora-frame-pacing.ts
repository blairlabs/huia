const AURORA_FRAME_MS = 1000 / 30;
const FRAME_JITTER_MS = 4;

export function nextAuroraDrawTime(
  lastDraw: number,
  now: number,
  throttled: boolean,
): number | null {
  if (!throttled) return now;

  if (now - lastDraw < AURORA_FRAME_MS - FRAME_JITTER_MS) return null;

  return Math.max(lastDraw + AURORA_FRAME_MS, now - FRAME_JITTER_MS);
}

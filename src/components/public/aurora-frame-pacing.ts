const AURORA_FRAME_MS = 1000 / 30;
const FRAME_JITTER_MS = 4;

/** Compute the next draw timestamp for the aurora WebGL loop, throttling steady-state frames to ~30 fps with a 4 ms jitter window and returning `null` to skip early frames. */
export function nextAuroraDrawTime(
  lastDraw: number,
  now: number,
  throttled: boolean,
): number | null {
  if (!throttled) return now;

  if (now - lastDraw < AURORA_FRAME_MS - FRAME_JITTER_MS) return null;

  return Math.max(lastDraw + AURORA_FRAME_MS, now - FRAME_JITTER_MS);
}

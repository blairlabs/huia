const WASH_FRAME_MS = 1000 / 30;
const FRAME_JITTER_MS = 4;

export function nextAuroraDrawTime(
  lastDraw: number,
  now: number,
  throttled: boolean,
): number | null {
  if (!throttled) return now;

  if (now - lastDraw < WASH_FRAME_MS - FRAME_JITTER_MS) return null;

  const onSchedule = lastDraw + WASH_FRAME_MS;

  return now - onSchedule > WASH_FRAME_MS / 2 ? now : onSchedule;
}

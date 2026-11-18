import { describe, expect, it } from "vite-plus/test";
import { nextAuroraDrawTime } from "@/components/public/aurora-frame-pacing";

function frameTimes(hz: number, seconds: number, start = 0) {
  return Array.from(
    { length: Math.round(hz * seconds) },
    (_, index) => start + ((index + 1) * 1000) / hz + (((index * 7919) % 11) - 5) * 0.05,
  );
}

function drawTimes(frames: readonly number[], throttled: (now: number) => boolean, lastDraw = 0) {
  const draws: number[] = [];
  let scheduled = lastDraw;

  for (const now of frames) {
    const next = nextAuroraDrawTime(scheduled, now, throttled(now));

    if (next === null) continue;

    scheduled = next;
    draws.push(now);
  }

  return draws;
}

function gaps(draws: readonly number[]) {
  return draws.slice(1).map((now, index) => now - draws[index]);
}

describe("nextAuroraDrawTime", () => {
  it.each([60, 75, 100, 120, 144, 165])(
    "holds a throttled wash at 30 fps on a %i Hz display",
    (hz) => {
      const draws = drawTimes(frameTimes(hz, 10), () => true);

      expect(draws.length).toBeGreaterThanOrEqual(298);
      expect(draws.length).toBeLessThanOrEqual(300);
    },
  );

  it("draws every second frame at 60 Hz without judder", () => {
    const frameGaps = gaps(drawTimes(frameTimes(60, 5), () => true));

    expect(Math.min(...frameGaps)).toBeGreaterThan(32);
    expect(Math.max(...frameGaps)).toBeLessThan(35);
  });

  it("draws every frame while not throttled", () => {
    const frames = frameTimes(120, 1);

    expect(drawTimes(frames, () => false)).toEqual(frames);
  });

  it("resumes the wash within two frames after a long unthrottled run", () => {
    const switchAt = 30_000;
    const frames = frameTimes(144, 31);
    const draws = drawTimes(frames, (now) => now >= switchAt);
    const firstThrottled = draws.find((now) => now >= switchAt);

    expect(firstThrottled).toBeLessThan(switchAt + 40);
  });

  it("does not burst after a pause", () => {
    const before = drawTimes(frameTimes(120, 1), () => true);
    const after = drawTimes(frameTimes(120, 1, 5000), () => true, before.at(-1));

    expect(Math.min(...gaps(after))).toBeGreaterThan(29);
  });
});

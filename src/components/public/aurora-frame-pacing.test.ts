import { describe, expect, it } from "vite-plus/test";
import { nextAuroraDrawTime } from "@/components/public/aurora-frame-pacing";
import { itemAt } from "@/shared/item-at-test-helper";

const auroraFrameMs = 1000 / 30;
const shortestGapMs = auroraFrameMs - 8;

function frameTimes(hz: number, seconds: number, start = 0) {
  return Array.from(
    { length: Math.round(hz * seconds) },
    (_, index) => start + ((index + 1) * 1000) / hz + (((index * 7919) % 11) - 5) * 0.05,
  );
}

function pace(frames: readonly number[], throttled: (now: number) => boolean, lastDraw = 0) {
  const draws: number[] = [];
  let scheduled = lastDraw;

  for (const now of frames) {
    const next = nextAuroraDrawTime(scheduled, now, throttled(now));

    if (next === null) continue;

    scheduled = next;
    draws.push(now);
  }

  return { draws, scheduled };
}

function gaps(draws: readonly number[]) {
  return draws.slice(1).map((now, index) => now - itemAt(draws, index));
}

describe("nextAuroraDrawTime", () => {
  it.each([60, 75, 100, 120, 144, 165])(
    "holds steady Aurora at 30 fps on a %i Hz display",
    (hz) => {
      const { draws } = pace(frameTimes(hz, 10), () => true);

      expect(draws.length).toBeGreaterThanOrEqual(298);
      expect(draws.length).toBeLessThanOrEqual(300);
    },
  );

  it("draws every second frame at 60 Hz without judder", () => {
    const frameGaps = gaps(pace(frameTimes(60, 5), () => true).draws);

    expect(Math.min(...frameGaps)).toBeGreaterThan(32);
    expect(Math.max(...frameGaps)).toBeLessThan(35);
  });

  it("draws every frame while not throttled", () => {
    const frames = frameTimes(120, 1);

    expect(pace(frames, () => false).draws).toEqual(frames);
  });

  it("resumes pacing within one Aurora frame after a long unthrottled run", () => {
    const switchAt = 30_000;
    const { draws } = pace(frameTimes(144, 31), (now) => now >= switchAt);
    const firstThrottled = draws.find((now) => now >= switchAt);

    expect(firstThrottled).toBeLessThan(switchAt + auroraFrameMs + 8);
  });

  it("does not burst after a long pause", () => {
    const before = pace(frameTimes(120, 1), () => true);
    const after = pace(frameTimes(120, 1, 5000), () => true, before.scheduled);

    expect(Math.min(...gaps(after.draws))).toBeGreaterThan(shortestGapMs);
  });

  it("does not burst after dropped frames", () => {
    const frames = frameTimes(120, 2).filter((_, index) => index % 17 !== 5 && index % 17 !== 6);
    const { draws } = pace(frames, () => true);

    expect(Math.min(...gaps(draws))).toBeGreaterThan(shortestGapMs);
  });
});

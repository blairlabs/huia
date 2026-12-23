import { expect, test } from "vite-plus/test";
import {
  nearestDayIndex,
  pointToPixels,
  registrationsLabel,
  SCRUB_DURATION_MS,
  SCRUB_MOTION_CLASS,
  SCRUB_TRANSITION,
  scrubTooltipText,
  scrubTransition,
  tooltipAnchorX,
} from "@/features/overview/registrations-scrub";
import { itemAt } from "@/shared/item-at-test-helper";

const days = [2, 0, 5, 9, 1];

test("the scrub snaps to the nearest day and stays inside the series", () => {
  expect(nearestDayIndex(0, days.length)).toBe(0);
  expect(nearestDayIndex(1, days.length)).toBe(4);
  expect(nearestDayIndex(0.5, days.length)).toBe(2);
  expect(nearestDayIndex(0.124, days.length)).toBe(0);
  expect(nearestDayIndex(0.126, days.length)).toBe(1);
  expect(nearestDayIndex(-0.4, days.length)).toBe(0);
  expect(nearestDayIndex(1.4, days.length)).toBe(4);
  expect(nearestDayIndex(0.9, 0)).toBe(0);
  expect(nearestDayIndex(0.2, 1)).toBe(0);
});

test("a fast scrub commits the latest day instead of blending the days it crossed", () => {
  const crossed = [0, 0.5, 1, 0.2].map((share) => nearestDayIndex(share, days.length));
  const latest = crossed.at(-1) ?? 0;

  expect(crossed).toEqual([0, 2, 4, 1]);
  expect(itemAt(days, latest)).toBe(0);
  expect(Number.isInteger(itemAt(days, latest))).toBe(true);
  expect(registrationsLabel(itemAt(days, latest))).toBe("0 registrations");
  expect(scrubTooltipText(itemAt(days, latest), "14 Nov")).toBe("0 registrations · 14 Nov");
  expect(scrubTooltipText(1, "15 Nov")).toBe(`${registrationsLabel(1)} · 15 Nov`);
});

test("the cursor eases on transform and snaps when reduced motion is requested", () => {
  expect(scrubTransition(false)).toBe(SCRUB_TRANSITION);
  expect(scrubTransition(false)).toBe(`transform ${SCRUB_DURATION_MS}ms var(--ease-out)`);
  expect(scrubTransition(false).startsWith("transform ")).toBe(true);
  expect(scrubTransition(true)).toBe("none");
  expect(SCRUB_MOTION_CLASS).toContain("transition-transform");
  expect(SCRUB_MOTION_CLASS).toContain("duration-200");
  expect(SCRUB_MOTION_CLASS).toContain("ease-[var(--ease-out)]");
  expect(SCRUB_MOTION_CLASS).toContain("motion-reduce:transition-none");
  expect(SCRUB_MOTION_CLASS).not.toContain("transition-all");
});

test("the marker target is the day's point, clamped so the tooltip stays in the chart", () => {
  const point = pointToPixels([320, 84], { width: 640, height: 168 }, { width: 320, height: 112 });

  expect(point).toEqual({ x: 160, y: 56 });
  expect(tooltipAnchorX(point.x, 320, 64)).toBe(160);
  expect(tooltipAnchorX(8, 320, 64)).toBe(64);
  expect(tooltipAnchorX(300, 320, 64)).toBe(256);
  expect(tooltipAnchorX(40, 80, 64)).toBe(40);
});

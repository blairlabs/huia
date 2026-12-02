import { expect, test } from "vite-plus/test";
import { eventImageSizes } from "@/shared/event-image-widths";

test("Event image sizes preserve aspect ratio and cap the width", () => {
  expect(eventImageSizes(1920, 1080)).toEqual([
    { width: 480, height: 270 },
    { width: 960, height: 540 },
    { width: 1440, height: 810 },
  ]);
});

test("Event image sizes use the actual capped width once, without upscaling", () => {
  expect(eventImageSizes(1000, 500)).toEqual([
    { width: 480, height: 240 },
    { width: 960, height: 480 },
    { width: 1000, height: 500 },
  ]);
  expect(eventImageSizes(480, 320)).toEqual([{ width: 480, height: 320 }]);
  expect(eventImageSizes(237, 101)).toEqual([{ width: 237, height: 101 }]);
});

test("Event image sizes cap portrait height and stay nonzero for extreme aspect ratios", () => {
  expect(eventImageSizes(1000, 4500)).toEqual([{ width: 480, height: 2160 }]);
  expect(eventImageSizes(1, 4000)).toEqual([{ width: 1, height: 2160 }]);
  expect(eventImageSizes(4000, 1)).toEqual([
    { width: 480, height: 1 },
    { width: 960, height: 1 },
    { width: 1440, height: 1 },
  ]);
});

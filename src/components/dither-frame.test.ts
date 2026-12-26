import { expect, test } from "vite-plus/test";
import { createDitherFrame } from "@/components/dither-frame";

const COLOR = 0xff_33_66_99;

const FIRST_BAYER_ROW = [0, 32, 8, 40, 2, 34, 10, 42].map((value) => (value + 0.5) / 64);

/** Whether a pixel of the first row is lit, from the wave formula written out in full. */
function isLit(x: number, size: { width: number; focusX: number; focusY: number }, t: number) {
  const nx = x / size.width;

  const wave =
    Math.sin(nx * 5.2 + t) * 0.18 +
    Math.sin(nx * 2.4 - t * 1.3) * 0.14 +
    Math.sin(nx * 3.3 + t * 0.7) * 0.12;

  const glow = 1 - Math.hypot(nx - size.focusX, -size.focusY * 1.4);

  return glow * 0.9 + 0.08 + wave > (FIRST_BAYER_ROW[x % 8] ?? Number.NaN);
}

test.for([0, 1, 17.3, 21_600])("a frame at phase %d matches the full wave formula", (t) => {
  const size = { width: 64, height: 9, focusX: 0.5, focusY: 0.3 };
  const pixels = new Uint32Array(size.width * size.height);

  createDitherFrame(size)(pixels, COLOR, t);

  const expected = Array.from({ length: size.width }, (_, x) => (isLit(x, size, t) ? COLOR : 0));

  expect(new Set(expected).size).toBe(2);
  expect([...pixels.subarray(0, size.width)]).toEqual(expected);
});

test("drawing a frame again clears pixels lit by an earlier one", () => {
  const size = { width: 40, height: 24, focusX: 0.8, focusY: 1 };
  const drawFrame = createDitherFrame(size);
  const reused = new Uint32Array(size.width * size.height);
  const fresh = new Uint32Array(size.width * size.height);

  drawFrame(reused, COLOR, 0);
  const first = [...reused];
  drawFrame(reused, COLOR, 3);
  drawFrame(fresh, COLOR, 3);

  expect([...reused]).toEqual([...fresh]);
  expect([...reused]).not.toEqual(first);
});

import { expect, test } from "vite-plus/test";
import { createDitherFrame } from "@/components/dither-frame";

const COLOR = 0xff_33_66_99;

type Size = { width: number; height: number; focusX: number; focusY: number };

/** The 8x8 Bayer threshold of a pixel, built from the bits of its position instead of a table. */
function bayerThreshold(x: number, y: number) {
  let value = 0;

  for (let bit = 0; bit < 3; bit += 1) {
    const xBit = (x >> bit) & 1;
    const yBit = (y >> bit) & 1;

    value = value * 4 + (xBit ^ yBit) * 2 + yBit;
  }

  return (value + 0.5) / 64;
}

/** Whether a pixel is lit, from the wave formula written out in full. */
function isLit(x: number, y: number, size: Size, t: number) {
  const nx = x / size.width;
  const ny = y / size.height;

  const wave =
    Math.sin(nx * 5.2 + t) * 0.18 +
    Math.sin(ny * 7.1 - t * 1.3 + nx * 2.4) * 0.14 +
    Math.sin((nx + ny) * 3.3 + t * 0.7) * 0.12;

  const glow = 1 - Math.hypot(nx - size.focusX, (ny - size.focusY) * 1.4);

  return glow * 0.9 + 0.08 + wave > bayerThreshold(x, y);
}

test.for([0, 1, 17.3, 21_600])("a frame at phase %d matches the full wave formula", (t) => {
  const size = { width: 64, height: 40, focusX: 0.5, focusY: 0.3 };
  const pixels = new Uint32Array(size.width * size.height);

  createDitherFrame(size)(pixels, COLOR, t);

  const expected = Array.from(pixels, (_, index) =>
    isLit(index % size.width, Math.floor(index / size.width), size, t) ? COLOR : 0,
  );

  expect(new Set(expected).size).toBe(2);
  expect([...pixels]).toEqual(expected);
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

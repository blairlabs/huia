import { shouldNeverHappen } from "@/shared/defects";

const BAYER_SIZE = 8;

const BAYER_THRESHOLDS = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28,
  52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7,
  39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
].map((value) => (value + 0.5) / 64);

/** Size in pixels of a dither frame, and the point its glow is centred on, as fractions of the width and height. */
export type DitherFrameOptions = {
  width: number;
  height: number;
  focusX: number;
  focusY: number;
};

/**
 * Prepares an animated dither frame, doing the work that no frame changes once.
 *
 * A pixel is lit when `glow + waves > threshold`. The glow and threshold never change. Each wave is
 * `sin(a + b)`, where only one of `a` and `b` depends on time and each depends on a single axis, so
 * `sin a cos b + cos a sin b` leaves a few multiplications per pixel and all trigonometry per row or
 * column.
 *
 * @returns A function that writes the frame at animation phase `t` into `pixels`, one 32-bit value per
 * pixel: `color` where lit, 0 (transparent) elsewhere.
 */
export function createDitherFrame({ width, height, focusX, focusY }: DitherFrameOptions) {
  const margin = new Float64Array(width * height);
  const rowWaveSin = new Float64Array(width);
  const rowWaveCos = new Float64Array(width);
  const diagonalSin = new Float64Array(width);
  const diagonalCos = new Float64Array(width);
  const columnWave = new Float64Array(width);

  for (let x = 0; x < width; x += 1) {
    const nx = x / width;

    rowWaveSin[x] = Math.sin(nx * 2.4) * 0.14;
    rowWaveCos[x] = Math.cos(nx * 2.4) * 0.14;
    diagonalSin[x] = Math.sin(nx * 3.3) * 0.12;
    diagonalCos[x] = Math.cos(nx * 3.3) * 0.12;
  }

  for (let y = 0; y < height; y += 1) {
    const ny = y / height;

    for (let x = 0; x < width; x += 1) {
      const glow = 1 - Math.hypot(x / width - focusX, (ny - focusY) * 1.4);

      const threshold =
        BAYER_THRESHOLDS[(y % BAYER_SIZE) * BAYER_SIZE + (x % BAYER_SIZE)] ??
        shouldNeverHappen("Expected a threshold for every Bayer cell");

      margin[y * width + x] = glow * 0.9 + 0.08 - threshold;
    }
  }

  return (pixels: Uint32Array, color: number, t: number) => {
    for (let x = 0; x < width; x += 1) columnWave[x] = Math.sin((x / width) * 5.2 + t) * 0.18;

    for (let y = 0; y < height; y += 1) {
      const ny = y / height;
      const rowPhase = ny * 7.1 - t * 1.3;
      const diagonalPhase = ny * 3.3 + t * 0.7;
      const rowSin = Math.sin(rowPhase);
      const rowCos = Math.cos(rowPhase);
      const phaseSin = Math.sin(diagonalPhase);
      const phaseCos = Math.cos(diagonalPhase);
      const start = y * width;

      for (let x = 0; x < width; x += 1) {
        const level =
          (margin[start + x] ?? 0) +
          (columnWave[x] ?? 0) +
          rowSin * (rowWaveCos[x] ?? 0) +
          rowCos * (rowWaveSin[x] ?? 0) +
          phaseSin * (diagonalCos[x] ?? 0) +
          phaseCos * (diagonalSin[x] ?? 0);

        pixels[start + x] = level > 0 ? color : 0;
      }
    }
  };
}

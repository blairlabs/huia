import { describe, expect, it } from "vite-plus/test";
import { oklchToSrgb, rgbToOklch } from "@/lib/color";

describe("oklchToSrgb", () => {
  it("keeps an out-of-gamut colour inside sRGB at the same lightness and hue", () => {
    const rgb = oklchToSrgb({ l: 0.86, c: 0.4, h: 250 });
    const back = rgbToOklch(rgb);

    expect(rgb.every((channel) => channel >= 0 && channel <= 1)).toBe(true);
    expect(back.l).toBeCloseTo(0.86, 2);
    expect(Math.abs(back.h - 250)).toBeLessThan(1);
  });

  it("returns an in-gamut colour unchanged", () => {
    const back = rgbToOklch(oklchToSrgb({ l: 0.6, c: 0.1, h: 30 }));

    expect(back.l).toBeCloseTo(0.6, 2);
    expect(back.c).toBeCloseTo(0.1, 2);
    expect(back.h).toBeCloseTo(30, 0);
  });

  it("returns grey for zero chroma", () => {
    const [r, g, b] = oklchToSrgb({ l: 0.3, c: 0, h: 0 });

    expect(r).toBe(g);
    expect(g).toBe(b);
  });
});

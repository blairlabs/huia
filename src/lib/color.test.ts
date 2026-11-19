import { describe, expect, it } from "vite-plus/test";
import {
  deriveDarkAccent,
  hexToHsl,
  hexToHsv,
  hexToRgb,
  hslToHex,
  hsvToHex,
  oklchToSrgb,
  parseHexColor,
  rgbToHex,
  rgbToOklch,
  syncHslFromColor,
  syncHsvFromColor,
} from "@/lib/color";

describe("deriveDarkAccent", () => {
  it("uses white for a pure black accent in dark mode", () => {
    expect(deriveDarkAccent("#000000")).toBe("#ffffff");
  });
});

describe("oklchToSrgb", () => {
  it("keeps an out-of-gamut colour inside sRGB at the same lightness and hue", () => {
    const rgb = oklchToSrgb({ l: 0.86, c: 0.4, h: 250 });
    const back = rgbToOklch(rgb);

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

describe("RGB, HSV, and HSL hex conversions", () => {
  const samples = [
    "#000000",
    "#ffffff",
    "#ff0000",
    "#00ff00",
    "#0000ff",
    "#ffff00",
    "#00ffff",
    "#ff00ff",
    "#0e7490",
    "#18181b",
    "#f97316",
    "#8b5cf6",
  ];

  it("round-trips RGB values through hex", () => {
    for (const hex of samples) {
      expect(rgbToHex(hexToRgb(hex))).toBe(hex);
    }
  });

  it("round-trips HSV values through hex", () => {
    for (const hex of samples) {
      expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    }
  });

  it("round-trips HSL values through hex", () => {
    for (const hex of samples) {
      expect(hslToHex(hexToHsl(hex))).toBe(hex);
    }
  });

  it("maps known colours to exact HSV and HSL coordinates", () => {
    expect(hexToHsv("#ff0000")).toEqual({ h: 0, s: 100, v: 100 });
    expect(hexToHsv("#00ff00")).toEqual({ h: 120, s: 100, v: 100 });
    expect(hexToHsv("#0000ff")).toEqual({ h: 240, s: 100, v: 100 });
    expect(hexToHsv("#000000")).toEqual({ h: 0, s: 0, v: 0 });
    expect(hexToHsv("#ffffff")).toEqual({ h: 0, s: 0, v: 100 });

    expect(hexToHsl("#ff0000")).toEqual({ h: 0, s: 100, l: 50 });
    expect(hexToHsl("#000000")).toEqual({ h: 0, s: 0, l: 0 });
    expect(hexToHsl("#ffffff")).toEqual({ h: 0, s: 0, l: 100 });
  });

  it("wraps hues cleanly at 360 and clamps out-of-range channels", () => {
    expect(hsvToHex({ h: 360, s: 100, v: 100 })).toBe("#ff0000");
    expect(hsvToHex({ h: -60, s: 100, v: 100 })).toBe("#ff00ff");
    expect(rgbToHex({ r: 300, g: -10, b: 128.4 })).toBe("#ff0080");
    expect(hslToHex({ h: 360, s: 120, l: 50 })).toBe("#ff0000");
  });
});

describe("parseHexColor", () => {
  it("normalizes 6-digit hex strings with or without #", () => {
    expect(parseHexColor("#0E7490")).toBe("#0e7490");
    expect(parseHexColor("  0e7490 ")).toBe("#0e7490");
  });

  it("rejects partial or invalid hex strings", () => {
    expect(parseHexColor("")).toBeUndefined();
    expect(parseHexColor("#abc")).toBeUndefined();
    expect(parseHexColor("#12345")).toBeUndefined();
    expect(parseHexColor("#1234567")).toBeUndefined();
    expect(parseHexColor("#gggggg")).toBeUndefined();
    expect(parseHexColor("blue")).toBeUndefined();
  });
});

describe("syncHsvFromColor and syncHslFromColor", () => {
  it("preserves hue at black and white in HSV", () => {
    expect(syncHsvFromColor("#000000", { h: 210, s: 80, v: 50 })).toEqual({ h: 210, s: 0, v: 0 });
    expect(syncHsvFromColor("#ffffff", { h: 210, s: 80, v: 50 })).toEqual({ h: 210, s: 0, v: 100 });
  });

  it("preserves saturation and hue at white or black in HSL so a following lightness edit produces colour", () => {
    const afterSat = syncHslFromColor("#ffffff", { h: 0, s: 100, l: 100 });

    expect(afterSat).toEqual({ h: 0, s: 100, l: 100 });
    expect(hslToHex({ ...afterSat, l: 50 })).toBe("#ff0000");

    const fromBlack = syncHslFromColor("#000000", { h: 240, s: 100, l: 0 });

    expect(fromBlack).toEqual({ h: 240, s: 100, l: 0 });
    expect(hslToHex({ ...fromBlack, l: 50 })).toBe("#0000ff");
  });

  it("preserves unrounded HSL channels when updating one channel", () => {
    const full = hexToHsl("#8b5cf6");

    expect(hslToHex(full)).toBe("#8b5cf6");
    expect(hslToHex({ ...full, l: Math.round(full.l) })).not.toBe("#895af6");
  });
});

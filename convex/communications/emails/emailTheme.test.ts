import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { emailDesignTokens } from "./emailTheme";

const STYLES_CSS = readFileSync(new URL("../../../src/styles.css", import.meta.url), "utf8");

const ROOT_PX = 16;

function cssBlock(selector: string): string {
  const start = STYLES_CSS.indexOf(`${selector} {`);
  const end = STYLES_CSS.indexOf("}", start);

  if (start === -1) {
    throw new Error(`src/styles.css has no ${selector} block`);
  }

  return STYLES_CSS.slice(start, end);
}

function cssVariable(block: string, name: string): string {
  const value = new RegExp(`--${name}:\\s*([^;]+);`, "u").exec(block)?.[1];

  if (value === undefined) {
    throw new Error(`src/styles.css has no --${name}`);
  }

  return value.trim();
}

function linearToSrgbByte(linear: number): number {
  const clamped = Math.min(1, Math.max(0, linear));
  const encoded = clamped <= 0.003_130_8 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;

  return Math.round(encoded * 255);
}

function oklchToHex(oklch: string): string {
  const match = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/u.exec(oklch);

  if (match === null) {
    throw new Error(`Expected an oklch() colour, got ${oklch}`);
  }

  const [lightness, chroma, hueDegrees] = match.slice(1).map(Number);
  const hue = (hueDegrees * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.396_337_777_4 * a + 0.215_803_757_3 * b) ** 3;
  const m = (lightness - 0.105_561_345_8 * a - 0.063_854_172_8 * b) ** 3;
  const s = (lightness - 0.089_484_177_5 * a - 1.291_485_548 * b) ** 3;

  const channels = [
    4.076_741_662_1 * l - 3.307_711_591_3 * m + 0.230_969_929_2 * s,
    -1.268_438_004_6 * l + 2.609_757_401_1 * m - 0.341_319_396_5 * s,
    -0.004_196_086_3 * l - 0.703_418_614_7 * m + 1.707_614_701 * s,
  ];

  return `#${channels.map((channel) => linearToSrgbByte(channel).toString(16).padStart(2, "0")).join("")}`;
}

test("oklch converts to the sRGB hex Tailwind publishes for its palette", () => {
  expect(oklchToHex("oklch(1 0 0)")).toBe("#ffffff");
  expect(oklchToHex("oklch(0 0 0)")).toBe("#000000");
  expect(oklchToHex("oklch(0.967 0.001 286.375)")).toBe("#f4f4f5");
});

test("email colours match the light theme tokens in src/styles.css", () => {
  const root = cssBlock(":root");

  for (const [name, hex] of Object.entries(emailDesignTokens.colors)) {
    expect({ name, hex }).toEqual({ name, hex: oklchToHex(cssVariable(root, name)) });
  }
});

test("email radius and font match the tokens in src/styles.css", () => {
  const radiusRem = Number.parseFloat(cssVariable(cssBlock(":root"), "radius"));
  const fontSans = cssVariable(cssBlock("@theme inline"), "font-sans");

  expect(emailDesignTokens.radius).toBe(`${radiusRem * ROOT_PX}px`);
  expect(fontSans.startsWith(`"${emailDesignTokens.fontFamily}"`)).toBe(true);
});

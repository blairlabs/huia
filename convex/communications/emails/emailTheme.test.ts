import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import { emailDesignTokens } from "@/convex/communications/emails/emailTheme";

const STYLES_CSS = readFileSync(new URL("../../../src/styles.css", import.meta.url), "utf8");

const TAILWIND_THEME_CSS = readFileSync(
  new URL("../../../node_modules/tailwindcss/theme.css", import.meta.url),
  "utf8",
);

const ROOT_PX = 16;

type Rgb = readonly [number, number, number];

function cssBlock(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  const end = css.indexOf("}", start);

  if (start === -1) {
    throw new Error(`Stylesheet has no ${selector} block`);
  }

  return css.slice(start, end);
}

function cssVariable(block: string, name: string): string {
  const value = new RegExp(`--${name}:\\s*([^;]+);`, "u").exec(block)?.[1];

  if (value === undefined) {
    throw new Error(`Stylesheet has no --${name}`);
  }

  return value.trim();
}

const appRoot = cssBlock(STYLES_CSS, ":root,\n.light");
const tailwindTheme = cssBlock(TAILWIND_THEME_CSS, "@theme default");

function linearToSrgb(linear: number): number {
  const clamped = Math.min(1, Math.max(0, linear));

  return clamped <= 0.003_130_8 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

function oklchToRgb(oklch: string): Rgb {
  const match = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+|none)\s*\)$/u.exec(oklch);

  if (match === null) {
    throw new Error(`Expected an oklch() colour, got ${oklch}`);
  }

  const lightness = Number(match[1]) / (match[2] === "%" ? 100 : 1);
  const chroma = Number(match[3]);
  const hue = match[4] === "none" ? 0 : (Number(match[4]) * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.396_337_777_4 * a + 0.215_803_757_3 * b) ** 3;
  const m = (lightness - 0.105_561_345_8 * a - 0.063_854_172_8 * b) ** 3;
  const s = (lightness - 0.089_484_177_5 * a - 1.291_485_548 * b) ** 3;

  return [
    linearToSrgb(4.076_741_662_1 * l - 3.307_711_591_3 * m + 0.230_969_929_2 * s),
    linearToSrgb(-1.268_438_004_6 * l + 2.609_757_401_1 * m - 0.341_319_396_5 * s),
    linearToSrgb(-0.004_196_086_3 * l - 0.703_418_614_7 * m + 1.707_614_701 * s),
  ];
}

function hexToRgb(hex: string): Rgb {
  const digits = hex.slice(1);
  const full = digits.length === 3 ? digits.replaceAll(/./gu, "$&$&") : digits;

  const channel = (index: number) =>
    Number.parseInt(full.slice(index * 2, index * 2 + 2), 16) / 255;

  return [channel(0), channel(1), channel(2)];
}

function mix(first: Rgb, second: Rgb, firstWeight: number): Rgb {
  const channel = (index: 0 | 1 | 2) =>
    first[index] * firstWeight + second[index] * (1 - firstWeight);

  return [channel(0), channel(1), channel(2)];
}

function splitWeighted(argument: string) {
  const separator = argument.lastIndexOf(" ");

  return {
    colour: argument.slice(0, separator).trim(),
    weight: Number.parseFloat(argument.slice(separator + 1)) / 100,
  };
}

function resolveColour(expression: string): Rgb {
  const value = expression.trim();
  const variable = /^var\(--([\w-]+)\)$/u.exec(value)?.[1];

  if (variable !== undefined) {
    return resolveColour(
      variable.startsWith("color-")
        ? cssVariable(tailwindTheme, variable)
        : cssVariable(appRoot, variable),
    );
  }

  if (value.startsWith("--alpha(") && value.endsWith(")")) {
    const [colour = "", opacity = ""] = value.slice("--alpha(".length, -1).split("/");

    return mix(
      resolveColour(colour),
      resolveColour("var(--background)"),
      Number.parseFloat(opacity) / 100,
    );
  }

  if (value.startsWith("color-mix(in srgb,") && value.endsWith(")")) {
    const [weighted = "", other = ""] = value.slice("color-mix(in srgb,".length, -1).split(",");
    const { colour, weight } = splitWeighted(weighted.trim());

    return mix(resolveColour(colour), resolveColour(other), weight);
  }

  if (value.startsWith("#")) return hexToRgb(value);

  return oklchToRgb(value);
}

function toHex(rgb: Rgb): string {
  return `#${rgb
    .map((channel) =>
      Math.round(channel * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

test("colour resolution matches the sRGB hex Tailwind publishes for its palette", () => {
  expect(toHex(resolveColour("oklch(1 0 0)"))).toBe("#ffffff");
  expect(toHex(resolveColour("#000"))).toBe("#000000");
  expect(toHex(resolveColour("var(--color-neutral-800)"))).toBe("#262626");
  expect(toHex(resolveColour("var(--color-zinc-100)"))).toBe("#f4f4f5");
});

test("email colours match the light theme tokens in src/styles.css, flattened onto the background", () => {
  for (const [name, hex] of Object.entries(emailDesignTokens.colors)) {
    expect({ name, hex }).toEqual({ name, hex: toHex(resolveColour(`var(--${name})`)) });
  }
});

test("email radius and font match the tokens in src/styles.css", () => {
  const radiusRem = Number.parseFloat(cssVariable(appRoot, "radius"));
  const fontSans = cssVariable(cssBlock(STYLES_CSS, "@theme inline"), "font-sans");

  expect(emailDesignTokens.radius).toBe(`${radiusRem * ROOT_PX}px`);
  expect(fontSans.startsWith(`"${emailDesignTokens.fontFamily}"`)).toBe(true);
});

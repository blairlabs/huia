/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import {
  THEME_DARK_BACKGROUND,
  THEME_DARK_CARD,
  THEME_LIGHT_BACKGROUND,
} from "@/features/organisation/theme-colors";

const STYLES = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

const ROOT_BLOCK = /(?:^|\n):root,\n\.light \{([^}]*)\}/u;
const DARK_BLOCK = /(?:^|\n)\.dark \{([^}]*)\}/u;

function cssBlock(pattern: RegExp): string {
  const body = pattern.exec(STYLES)?.[1];

  if (body === undefined) throw new Error("src/styles.css is missing a theme block");

  return body;
}

function declaration(body: string, property: string): string {
  const line = body
    .split("\n")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${property}:`));

  if (line === undefined) throw new Error(`${property} is missing from src/styles.css`);

  return line
    .slice(property.length + 1)
    .trim()
    .replace(/;$/u, "");
}

const NEUTRAL_950_LIGHTNESS = 0.145;

function greyToSrgb(lightness: number): number {
  const linear = lightness ** 3;

  return linear <= 0.003_130_8 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
}

function srgbToGrey(channel: number): number {
  const linear = channel <= 0.040_45 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

  return Math.round(Math.cbrt(linear) * 1000) / 1000;
}

function mixWithWhite(channel: number, share: number): number {
  return channel * share + (1 - share);
}

describe("theme colours", () => {
  it("are resolved from the surface expressions in src/styles.css", () => {
    const root = cssBlock(ROOT_BLOCK);
    const dark = cssBlock(DARK_BLOCK);
    const darkBackground = mixWithWhite(greyToSrgb(NEUTRAL_950_LIGHTNESS), 0.95);
    const darkCard = mixWithWhite(darkBackground, 0.98);

    expect(declaration(root, "--background")).toBe("var(--color-white)");
    expect(THEME_LIGHT_BACKGROUND).toEqual({ l: 1, c: 0, h: 0 });

    expect(declaration(dark, "--background")).toBe(
      "color-mix(in srgb, var(--color-neutral-950) 95%, var(--color-white))",
    );
    expect(THEME_DARK_BACKGROUND).toEqual({ l: srgbToGrey(darkBackground), c: 0, h: 0 });

    expect(declaration(dark, "--card")).toBe(
      "color-mix(in srgb, var(--background) 98%, var(--color-white))",
    );
    expect(THEME_DARK_CARD).toEqual({ l: srgbToGrey(darkCard), c: 0, h: 0 });
  });
});

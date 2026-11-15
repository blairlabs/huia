/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { RING_COLOR_HEX } from "@/features/printables/badge-cut-guides";

const STYLES = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

const TAILWIND_THEME = readFileSync(
  new URL("../../../node_modules/tailwindcss/theme.css", import.meta.url),
  "utf8",
);

function lightRingToken(): string {
  const value = /:root,\n\.light \{[^}]*--ring: var\(--(color-[a-z]+-\d+)\);/u.exec(STYLES)?.[1];

  if (!value) throw new Error("src/styles.css is missing the light --ring token");

  return value;
}

function greyLightness(token: string): number {
  const value = new RegExp(`--${token}: oklch\\(([\\d.]+)% 0 none\\);`, "u").exec(
    TAILWIND_THEME,
  )?.[1];

  if (!value) throw new Error(`${token} is not a neutral grey in the Tailwind theme`);

  return Number(value) / 100;
}

function greyHex(lightness: number): string {
  const linear = lightness ** 3;
  const srgb = linear <= 0.003_130_8 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
  const byte = Math.round(srgb * 255);
  const channel = byte.toString(16).padStart(2, "0");

  return `#${channel}${channel}${channel}`;
}

describe("cut guide colour", () => {
  it("is the light --ring token from src/styles.css", () => {
    expect(RING_COLOR_HEX).toBe(greyHex(greyLightness(lightRingToken())));
  });
});

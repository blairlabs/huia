/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Oklch } from "@/lib/color";
import { THEME_DARK_BACKGROUND, THEME_DARK_CARD, THEME_LIGHT_BACKGROUND } from "./theme-colors";

const STYLES = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

const ROOT_BLOCK = /(?:^|\n):root \{([^}]*)\}/u;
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

function oklch(value: string): Oklch {
  const parts = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/u.exec(value);

  if (parts === null) throw new Error(`Expected an oklch triple, got ${value}`);

  return { l: Number(parts[1]), c: Number(parts[2]), h: Number(parts[3]) };
}

describe("theme colours", () => {
  it("match the custom properties in src/styles.css", () => {
    const root = cssBlock(ROOT_BLOCK);
    const dark = cssBlock(DARK_BLOCK);

    expect(oklch(declaration(root, "--background"))).toEqual(THEME_LIGHT_BACKGROUND);
    expect(oklch(declaration(dark, "--background"))).toEqual(THEME_DARK_BACKGROUND);
    expect(oklch(declaration(dark, "--card"))).toEqual(THEME_DARK_CARD);
  });
});

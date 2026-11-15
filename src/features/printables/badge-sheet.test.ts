import { describe, expect, it } from "vite-plus/test";
import { badgeSheet } from "@/features/printables/badge-sheet";
import { rectPath } from "@/features/printables/badge-cut-guides";
import { mmToPt } from "@/shared/badge-geometry";

const CR80 = { widthMm: 86, heightMm: 54 };

function sheetOf(count: number, badge = CR80) {
  const items = Array.from({ length: count }, (_, index) => `p${index}`);

  return badgeSheet({ paperSize: "a4", badge }, items, (item) => item);
}

function pathNumbers(path: string, pattern: RegExp): number[] {
  return [...path.matchAll(pattern)].map((match) => Number(match[1]));
}

function cutLineCoordinates(path: string) {
  return {
    xs: new Set([...pathNumbers(path, /M(-?[\d.]+) /gu), ...pathNumbers(path, /H(-?[\d.]+)/gu)]),
    ys: new Set([
      ...pathNumbers(path, /M-?[\d.]+ (-?[\d.]+)/gu),
      ...pathNumbers(path, /V(-?[\d.]+)/gu),
    ]),
  };
}

describe("badge sheet", () => {
  it("butts neighbouring badges together so they share one cut line", () => {
    const [page] = sheetOf(10).pages;
    const { xs, ys } = cutLineCoordinates(page.cutGuidePath);

    expect(xs.size).toBe(3);
    expect(ys.size).toBe(6);
  });

  it("places badges edge to edge from the centred origin", () => {
    const [page] = sheetOf(10).pages;
    const [first, second, third] = page.badges.map((badge) => badge.rect);

    expect(first.x).toBeCloseTo(mmToPt(19), 9);
    expect(first.y).toBeCloseTo(mmToPt(13.5), 9);
    expect(second.x).toBeCloseTo(first.x + first.width, 9);
    expect(third.y).toBeCloseTo(first.y + first.height, 9);
  });

  it("draws every badge outline in one path so shared edges never double up", () => {
    const [page] = sheetOf(2).pages;

    expect(page.cutGuidePath).toBe(page.badges.map((badge) => rectPath(badge.rect)).join(""));
    expect(page.cutGuidePath.match(/Z/gu)).toHaveLength(2);
  });

  it("only outlines the badges printed on a partly filled last sheet", () => {
    const sheet = sheetOf(13);

    expect(sheet.perSheet).toBe(10);
    expect(sheet.pages.map((page) => page.badges.length)).toEqual([10, 3]);
    expect(sheet.pages[1].cutGuidePath.match(/Z/gu)).toHaveLength(3);
    expect(sheet.pages[1].badges[0].rect).toEqual(sheet.pages[0].badges[0].rect);
  });
});

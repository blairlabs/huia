import { describe, expect, it } from "vite-plus/test";
import {
  PAPER_SIZES,
  SHEET_MARGIN_MM,
  badgeAccentHeightMm,
  badgeSideLimitsMm,
  badgeSpacingMm,
  isBadgeSizeValid,
  mmToPt,
  sheetGrid,
} from "@/shared/badge-geometry";
import type { PaperSize } from "@/shared/badge-geometry";

const SHEET_SIDES_MM: Record<PaperSize, [number, number]> = { a4: [210, 297], a3: [297, 420] };

function badgesThatFit(sheetWidth: number, sheetHeight: number, width: number, height: number) {
  return (
    Math.floor((sheetWidth - 2 * SHEET_MARGIN_MM) / width) *
    Math.floor((sheetHeight - 2 * SHEET_MARGIN_MM) / height)
  );
}

describe("badge geometry", () => {
  it("converts millimetres to points at exactly 72 per inch", () => {
    expect(mmToPt(25.4)).toBe(72);
    expect(mmToPt(210)).toBeCloseTo(595.2756, 4);
  });

  it("scales padding with the short side and the accent with the height", () => {
    expect(badgeSpacingMm({ widthMm: 110, heightMm: 150 })).toBe(8);
    expect(badgeSpacingMm({ widthMm: 102, heightMm: 76 })).toBe(5);
    expect(badgeSpacingMm({ widthMm: 86, heightMm: 54 })).toBe(4);
    expect(badgeAccentHeightMm({ widthMm: 110, heightMm: 150 })).toBe(8);
    expect(badgeAccentHeightMm({ widthMm: 90, heightMm: 120 })).toBe(6);
    expect(badgeAccentHeightMm({ widthMm: 86, heightMm: 54 })).toBe(4);
  });

  it("accepts a badge that fits the sheet either way round", () => {
    expect(badgeSideLimitsMm("a4")).toEqual({ shortMm: 190, longMm: 277 });
    expect(isBadgeSizeValid({ paperSize: "a4", badge: { widthMm: 250, heightMm: 150 } })).toBe(
      true,
    );
    expect(isBadgeSizeValid({ paperSize: "a4", badge: { widthMm: 150, heightMm: 250 } })).toBe(
      true,
    );
    expect(isBadgeSizeValid({ paperSize: "a4", badge: { widthMm: 200, heightMm: 200 } })).toBe(
      false,
    );
    expect(isBadgeSizeValid({ paperSize: "a4", badge: { widthMm: 29, heightMm: 60 } })).toBe(false);
  });

  it("reports an invariant violation when sheet layout receives dimensions that cannot fit", () => {
    expect(() => sheetGrid({ paperSize: "a4", badge: { widthMm: 200, heightMm: 200 } })).toThrow(
      "A 200 × 200 mm badge does not fit on A4",
    );
  });

  it("turns the sheet whichever way fits more badges", () => {
    const tall = sheetGrid({ paperSize: "a3", badge: { widthMm: 110, heightMm: 150 } });
    const wide = sheetGrid({ paperSize: "a4", badge: { widthMm: 110, heightMm: 150 } });

    expect(tall).toMatchObject({ orientation: "portrait", columns: 2, rows: 2, perSheet: 4 });
    expect(wide).toMatchObject({ orientation: "landscape", columns: 2, rows: 1, perSheet: 2 });
  });

  it("centres the grid with no gaps between badges", () => {
    const grid = sheetGrid({ paperSize: "a4", badge: { widthMm: 86, heightMm: 54 } });

    expect(grid).toMatchObject({ columns: 2, rows: 5, originXMm: 19, originYMm: 13.5 });
  });

  it("fits the most badges either orientation allows, inside the margin and centred", () => {
    for (const paperSize of PAPER_SIZES) {
      const [short, long] = SHEET_SIDES_MM[paperSize];
      const limits = badgeSideLimitsMm(paperSize);

      for (let widthMm = 30; widthMm <= limits.longMm; widthMm += 7) {
        for (let heightMm = 30; heightMm <= limits.longMm; heightMm += 11) {
          const badge = { widthMm, heightMm };

          if (!isBadgeSizeValid({ paperSize, badge })) continue;

          const grid = sheetGrid({ paperSize, badge });
          const right = grid.sheetWidthMm - grid.originXMm - grid.columns * widthMm;
          const bottom = grid.sheetHeightMm - grid.originYMm - grid.rows * heightMm;

          expect(grid.perSheet).toBe(
            Math.max(
              badgesThatFit(short, long, widthMm, heightMm),
              badgesThatFit(long, short, widthMm, heightMm),
            ),
          );
          expect(grid.originXMm).toBeGreaterThanOrEqual(SHEET_MARGIN_MM);
          expect(grid.originYMm).toBeGreaterThanOrEqual(SHEET_MARGIN_MM);
          expect(right).toBeCloseTo(grid.originXMm, 9);
          expect(bottom).toBeCloseTo(grid.originYMm, 9);
        }
      }
    }
  });
});

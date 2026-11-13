import { describe, expect, it } from "vitest";
import {
  SHEET_MARGIN_MM,
  badgeAccentHeightMm,
  badgeSpacingMm,
  maxBadgeHeightMm,
  maxBadgeWidthMm,
  mmToPt,
  sheetGrid,
  type PaperSize,
  type SheetOrientation,
} from "./badge-geometry";

const SHEETS: { paperSize: PaperSize; sheetOrientation: SheetOrientation }[] = [
  { paperSize: "a4", sheetOrientation: "portrait" },
  { paperSize: "a4", sheetOrientation: "landscape" },
  { paperSize: "a3", sheetOrientation: "portrait" },
  { paperSize: "a3", sheetOrientation: "landscape" },
];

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

  it("centres the grid with no gaps between badges", () => {
    const grid = sheetGrid({
      paperSize: "a3",
      sheetOrientation: "landscape",
      badge: { widthMm: 110, heightMm: 150 },
    });

    expect(grid).toMatchObject({ columns: 3, rows: 1, originXMm: 45, originYMm: 73.5 });
  });

  it("fits the most credit-card badges a 10 mm margin allows", () => {
    const counts = SHEETS.map(
      (sheet) => sheetGrid({ ...sheet, badge: { widthMm: 86, heightMm: 54 } }).perSheet,
    );

    expect(counts).toEqual([10, 9, 21, 20]);
  });

  it("keeps every badge inside the margin and the leftover space even on both sides", () => {
    for (const sheet of SHEETS) {
      for (
        let widthMm = 30;
        widthMm <= maxBadgeWidthMm(sheet.paperSize, sheet.sheetOrientation);
        widthMm += 7
      ) {
        for (
          let heightMm = 30;
          heightMm <= maxBadgeHeightMm(sheet.paperSize, sheet.sheetOrientation);
          heightMm += 11
        ) {
          const grid = sheetGrid({ ...sheet, badge: { widthMm, heightMm } });
          const right = grid.sheetWidthMm - grid.originXMm - grid.columns * widthMm;
          const bottom = grid.sheetHeightMm - grid.originYMm - grid.rows * heightMm;

          expect(grid.originXMm).toBeGreaterThanOrEqual(SHEET_MARGIN_MM);
          expect(grid.originYMm).toBeGreaterThanOrEqual(SHEET_MARGIN_MM);
          expect(right).toBeCloseTo(grid.originXMm, 9);
          expect(bottom).toBeCloseTo(grid.originYMm, 9);
          expect(grid.originXMm - SHEET_MARGIN_MM).toBeLessThan(widthMm / 2);
          expect(grid.originYMm - SHEET_MARGIN_MM).toBeLessThan(heightMm / 2);
        }
      }
    }
  });
});

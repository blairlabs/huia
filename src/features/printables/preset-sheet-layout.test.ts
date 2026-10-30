import { describe, expect, it } from "vitest";
import { mmToPt } from "@/features/printables/printable-types";
import { PRINTABLE_KIND_PRESETS } from "@/shared/printable-kinds";
import { presetSheetLayout } from "./preset-sheet-layout";

describe("presetSheetLayout", () => {
  it("folds an A3 portrait sheet in half to two A4 landscape faces", () => {
    const layout = presetSheetLayout(PRINTABLE_KIND_PRESETS.tentA4);

    expect(layout.pageWidthPt).toBeCloseTo(mmToPt(297));
    expect(layout.pageHeightPt).toBeCloseTo(mmToPt(420));
    expect(layout.foldYPt).toBeCloseTo(mmToPt(210));
    expect(layout.faceWidthPt).toBeCloseTo(mmToPt(297));
    expect(layout.faceHeightPt).toBeCloseTo(mmToPt(210));
  });

  it("folds an A4 portrait sheet in half to two A5 landscape faces", () => {
    const layout = presetSheetLayout(PRINTABLE_KIND_PRESETS.tentA5);

    expect(layout.pageWidthPt).toBeCloseTo(mmToPt(210));
    expect(layout.pageHeightPt).toBeCloseTo(mmToPt(297));
    expect(layout.foldYPt).toBeCloseTo(mmToPt(148.5));
    expect(layout.faceWidthPt).toBeCloseTo(mmToPt(210));
    expect(layout.faceHeightPt).toBeCloseTo(mmToPt(148.5));
  });

  it.each(["tentA4", "tentA5"] as const)(
    "puts the %s fold on the sheet centre with one face on each side",
    (kind) => {
      const layout = presetSheetLayout(PRINTABLE_KIND_PRESETS[kind]);
      const [back, front] = layout.faces;

      expect(layout.foldYPt).toBeCloseTo(layout.pageHeightPt / 2);
      expect(back).toEqual({ xPt: 0, yPt: 0, rotated: true });
      expect(front).toEqual({ xPt: 0, yPt: layout.foldYPt, rotated: false });
      expect(layout.faceWidthPt).toBeCloseTo(layout.pageWidthPt);
      expect(back.yPt + layout.faceHeightPt).toBeCloseTo(front.yPt);
      expect(front.yPt + layout.faceHeightPt).toBeCloseTo(layout.pageHeightPt);
    },
  );

  it("fills an A4 landscape sheet with one unfolded placard", () => {
    const layout = presetSheetLayout(PRINTABLE_KIND_PRESETS.placard);

    expect(layout.foldYPt).toBeNull();
    expect(layout.faces).toEqual([{ xPt: 0, yPt: 0, rotated: false }]);
    expect(layout.faceWidthPt).toBeCloseTo(layout.pageWidthPt);
    expect(layout.faceHeightPt).toBeCloseTo(layout.pageHeightPt);
  });
});

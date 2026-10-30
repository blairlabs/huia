import { mmToPt } from "@/features/printables/printable-types";
import { sheetDimensionsMm } from "@/shared/badge-geometry";
import type { PrintableKindPreset } from "@/shared/printable-kinds";

export type FacePlacement = {
  xPt: number;
  yPt: number;
  rotated: boolean;
};

export type PresetSheetLayout = {
  pageWidthPt: number;
  pageHeightPt: number;
  faceWidthPt: number;
  faceHeightPt: number;
  foldYPt: number | null;
  faces: FacePlacement[];
};

export function presetSheetLayout(preset: PrintableKindPreset): PresetSheetLayout {
  const sheet = sheetDimensionsMm(preset.paperSize, preset.sheetOrientation);
  const faceHeightPt = mmToPt(preset.faceHeightMm);

  return {
    pageWidthPt: mmToPt(sheet.width),
    pageHeightPt: mmToPt(sheet.height),
    faceWidthPt: mmToPt(preset.faceWidthMm),
    faceHeightPt,
    foldYPt: preset.folded ? faceHeightPt : null,
    faces: preset.folded
      ? [
          { xPt: 0, yPt: 0, rotated: true },
          { xPt: 0, yPt: faceHeightPt, rotated: false },
        ]
      : [{ xPt: 0, yPt: 0, rotated: false }],
  };
}

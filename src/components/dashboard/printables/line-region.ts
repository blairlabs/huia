import { closestBadgeFontWeight } from "./badge-font-assets";
import {
  alignmentToFlex,
  DEFAULT_LINE_TEXT_COLOR,
  fitLineFontSize,
  lineFontSizePt,
  resolveBadgeLine,
} from "@/components/dashboard/printables/badge-layout";
import type { BadgeLine, BadgeParticipant } from "@/components/dashboard/printables/types";
import { mmToPt } from "@/components/dashboard/printables/types";

export type LineRegionAlign = "flex-start" | "center" | "flex-end";

export type ComputedBadgeLine = {
  key: string;
  value: string;
  alignSelf: LineRegionAlign;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  color: string;
  textAlign: "left" | "center" | "right";
};

export function computeLineRegionTextWidth(widthPt: number, maxWidthPt?: number) {
  return Math.max(0, maxWidthPt ?? widthPt - 20);
}

export function computeLineRegionGapPt(lineGapMm: number) {
  return mmToPt(lineGapMm);
}

export function computeBadgeLines({
  lines,
  participant,
  textWidth,
}: {
  lines: BadgeLine[];
  participant?: BadgeParticipant;
  textWidth: number;
}): ComputedBadgeLine[] {
  const fitWidth = textWidth + 28;

  return lines.flatMap((line) => {
    const value = resolveBadgeLine(line.template, participant);

    if (!value) return [];

    return [
      {
        key: `${line.id}:${line.order}`,
        value,
        alignSelf: alignmentToFlex(line.horizontalAlignment),
        fontFamily: line.fontFamily,
        fontSize: fitLineFontSize(value, lineFontSizePt(line), fitWidth),
        // Saved lines can hold a weight the family no longer ships (Lato has
        // no 500/600); render the nearest face it has.
        fontWeight: closestBadgeFontWeight(line.fontFamily, line.fontWeight),
        color: line.textColor || DEFAULT_LINE_TEXT_COLOR,
        textAlign: line.horizontalAlignment,
      },
    ];
  });
}

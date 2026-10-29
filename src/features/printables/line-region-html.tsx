import type { BadgeLine } from "@/features/printables/printable-types";
import { badgeFontStack } from "@/features/printables/badge-font-css";
import {
  computeBadgeLines,
  computeLineRegionGapPt,
  computeLineRegionTextWidth,
  type LineRegionAlign,
} from "@/features/printables/line-region";

export function LineRegionHtml({
  lines,
  participant,
  widthPt,
  maxWidthPt,
  lineGapMm,
  align = "center",
}: {
  lines: BadgeLine[];
  participant?: undefined;
  widthPt: number;
  maxWidthPt?: number;
  lineGapMm: number;
  align?: LineRegionAlign;
}) {
  if (lines.length === 0) return <div />;

  const textWidth = computeLineRegionTextWidth(widthPt, maxWidthPt);
  const computedLines = computeBadgeLines({ lines, participant, textWidth });

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: computeLineRegionGapPt(lineGapMm),
        alignItems: align,
      }}
    >
      {computedLines.map((line) => (
        <div
          key={line.key}
          style={{
            maxWidth: textWidth,
            alignSelf: line.alignSelf,
            fontFamily: badgeFontStack(line.fontFamily),
            fontSize: line.fontSize,
            fontWeight: line.fontWeight,
            color: line.color,
            lineHeight: 1.1,
            hyphens: "none",
            overflowWrap: "normal",
            wordBreak: "keep-all",
            textAlign: line.textAlign,
            whiteSpace: "pre-wrap",
          }}
        >
          {line.value}
        </div>
      ))}
    </div>
  );
}

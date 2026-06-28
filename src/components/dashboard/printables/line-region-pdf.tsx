import { Text, View } from "@react-pdf/renderer";
import type { BadgeLine, BadgeParticipant } from "@/components/dashboard/printables/types";
import { badgeFontFamiliesPdf } from "@/components/dashboard/printables/badge-font-css";
import {
  computeBadgeLines,
  computeLineRegionGapPt,
  computeLineRegionTextWidth,
  type LineRegionAlign,
} from "@/components/dashboard/printables/line-region";

export function LineRegionPdf({
  lines,
  participant,
  widthPt,
  maxWidthPt,
  lineGapMm,
  align = "center",
}: {
  lines: BadgeLine[];
  participant?: BadgeParticipant;
  widthPt: number;
  maxWidthPt?: number;
  lineGapMm: number;
  align?: LineRegionAlign;
}) {
  if (lines.length === 0) return <View />;

  const textWidth = computeLineRegionTextWidth(widthPt, maxWidthPt);
  const computedLines = computeBadgeLines({ lines, participant, textWidth });

  return (
    <View
      key={lines.map((line) => `${line.id}:${line.order}`).join(",")}
      style={{ gap: computeLineRegionGapPt(lineGapMm), alignItems: align }}
    >
      {computedLines.map((line) => (
        <Text
          key={line.key}
          style={{
            maxWidth: textWidth,
            alignSelf: line.alignSelf,
            fontFamily: badgeFontFamiliesPdf(line.fontFamily),
            fontSize: line.fontSize,
            fontWeight: line.fontWeight,
            color: line.color,
            textAlign: line.textAlign,
          }}
        >
          {line.value}
        </Text>
      ))}
    </View>
  );
}

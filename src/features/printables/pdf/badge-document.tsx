import { Document, Page, Path, Svg } from "@react-pdf/renderer";
import { BadgePdf } from "@/features/printables/pdf/badge-pdf";
import { registerBadgeFonts } from "@/features/printables/pdf/badge-fonts";
import { computeBadgeLayout } from "@/features/printables/badge-layout";
import { badgeSheet } from "@/features/printables/badge-sheet";
import { RING_COLOR_HEX, CUT_GUIDE_STROKE_PT } from "@/features/printables/badge-cut-guides";
import type { BadgeTextMeasurer } from "@/features/printables/badge-text-metrics";
import type {
  BadgeBranding,
  BadgeConfig,
  BadgeParticipant,
} from "@/features/printables/printable-types";

registerBadgeFonts();

export function BadgeSheetDocument({
  participants,
  branding,
  config,
  measure,
}: {
  participants: BadgeParticipant[];
  branding: BadgeBranding;
  config: BadgeConfig;
  measure: BadgeTextMeasurer;
}) {
  const sheet = badgeSheet(config, participants, (participant) => participant.id);

  return (
    <Document>
      {sheet.pages.map((page) => (
        <Page key={page.key} size={[sheet.widthPt, sheet.heightPt]}>
          {page.badges.map(({ item: participant, rect }) => (
            <BadgePdf
              key={participant.id}
              rect={rect}
              layout={computeBadgeLayout({ config, branding, participant, measure })}
            />
          ))}
          <Svg
            viewBox={`0 0 ${sheet.widthPt} ${sheet.heightPt}`}
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: sheet.widthPt,
              height: sheet.heightPt,
            }}
          >
            <Path
              d={page.cutGuidePath}
              fill="none"
              stroke={RING_COLOR_HEX}
              strokeWidth={CUT_GUIDE_STROKE_PT}
            />
          </Svg>
        </Page>
      ))}
    </Document>
  );
}

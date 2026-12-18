import { Document, Page, Path, Svg } from "@react-pdf/renderer";
import { BadgePdf } from "@/features/badges/pdf/badge-pdf";
import { registerBadgeFonts } from "@/features/badges/pdf/badge-fonts";
import { computeBadgeLayout } from "@/features/badges/badge-layout";
import { badgeSheet } from "@/features/badges/badge-sheet";
import { RING_COLOR_HEX, CUT_GUIDE_STROKE_PT } from "@/features/badges/badge-cut-guides";
import type { BadgeTextMeasurer } from "@/features/badges/badge-text-metrics";
import type { BadgeBranding, BadgeConfig, BadgeParticipant } from "@/features/badges/badge-types";

registerBadgeFonts();

/**
 * Render the printable PDF document of badge sheets with cut guides.
 */
export function BadgeSheetDocument({
  participants,
  branding,
  config,
  measure,
}: {
  participants: (BadgeParticipant | undefined)[];
  branding: BadgeBranding;
  config: BadgeConfig;
  measure: BadgeTextMeasurer;
}) {
  const badges = participants.map((participant, index) => ({
    participant,
    key: participant?.id ?? `placeholder-${index}`,
  }));

  const sheet = badgeSheet(config, badges, (badge) => badge.key);

  return (
    <Document>
      {sheet.pages.map((page) => (
        <Page key={page.key} size={[sheet.widthPt, sheet.heightPt]}>
          {page.badges.map(({ item: { participant, key }, rect }) => (
            <BadgePdf
              key={key}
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

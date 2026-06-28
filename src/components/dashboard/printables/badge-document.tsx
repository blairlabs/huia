import { Document, Page, View } from "@react-pdf/renderer";
import { Badge } from "@/components/dashboard/printables/badge";
import { registerBadgeFonts } from "@/components/dashboard/printables/fonts";
import { mmToPt, PAPER_SIZES } from "@/components/dashboard/printables/types";
import type {
  BadgeBranding,
  BadgeConfig,
  BadgeParticipant,
} from "@/components/dashboard/printables/types";

registerBadgeFonts();

function chunk<T>(items: T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    pages.push(items.slice(i, i + size));
  }
  return pages;
}

// Pack as many fixed-size badges onto each sheet as fit, minimising wasted paper.
function computeLayout(config: BadgeConfig) {
  const paper =
    config.sheetOrientation === "landscape"
      ? {
          widthPt: PAPER_SIZES[config.paperSize].heightPt,
          heightPt: PAPER_SIZES[config.paperSize].widthPt,
        }
      : PAPER_SIZES[config.paperSize];
  const badgeWidthPt = mmToPt(config.badgeWidthMm);
  const badgeHeightPt = mmToPt(config.badgeHeightMm);
  const cutGuideBleedPt = config.cutGuides ? mmToPt(config.cutGuideStrokeWidthMm) : 0;
  const sheetMarginPt = mmToPt(config.sheetMarginMm);
  const gapXPt = mmToPt(config.sheetBadgeGapXMm);
  const gapYPt = mmToPt(config.sheetBadgeGapYMm);
  const cellWidthPt = badgeWidthPt + cutGuideBleedPt * 2;
  const cellHeightPt = badgeHeightPt + cutGuideBleedPt * 2;
  const contentWidth = paper.widthPt - sheetMarginPt * 2;
  const contentHeight = paper.heightPt - sheetMarginPt * 2;
  const cols = Math.max(1, Math.floor((contentWidth + gapXPt) / (cellWidthPt + gapXPt)));
  const rows = Math.max(1, Math.floor((contentHeight + gapYPt) / (cellHeightPt + gapYPt)));
  return {
    pageSize: [paper.widthPt, paper.heightPt] as [number, number],
    badgeWidthPt,
    badgeHeightPt,
    sheetMarginPt,
    gapXPt,
    gapYPt,
    contentWidth: cols * cellWidthPt + Math.max(0, cols - 1) * gapXPt,
    perPage: cols * rows,
  };
}

export function BadgeSheetDocument({
  participants,
  branding,
  config,
}: {
  participants: BadgeParticipant[];
  branding: BadgeBranding;
  config: BadgeConfig;
}) {
  const layout = computeLayout(config);
  const pages = chunk(participants, layout.perPage);

  return (
    <Document>
      {pages.map((pageParticipants) => (
        <Page
          key={pageParticipants[0]?.id ?? "page"}
          size={layout.pageSize}
          style={{ padding: layout.sheetMarginPt, backgroundColor: "#ffffff" }}
        >
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              width: layout.contentWidth,
              columnGap: layout.gapXPt,
              rowGap: layout.gapYPt,
            }}
          >
            {pageParticipants.map((participant) => (
              <Badge
                key={participant.id}
                participant={participant}
                branding={branding}
                config={config}
                widthPt={layout.badgeWidthPt}
                heightPt={layout.badgeHeightPt}
              />
            ))}
          </View>
        </Page>
      ))}
    </Document>
  );
}

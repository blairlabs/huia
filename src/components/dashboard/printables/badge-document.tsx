import { Document, Page, View } from "@react-pdf/renderer";
import { SHEET_MARGIN_MM } from "@/convex/lib/badge_geometry";
import { Badge } from "@/components/dashboard/printables/badge";
import { registerBadgeFonts } from "@/components/dashboard/printables/fonts";
import { mmToPt, PAPER_SIZES } from "@/components/dashboard/printables/types";
import type {
  BadgeBranding,
  BadgeConfig,
  BadgeParticipant,
} from "@/components/dashboard/printables/types";

registerBadgeFonts();

const PAGE_MARGIN_PT = mmToPt(SHEET_MARGIN_MM);

function chunk<T>(items: T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    pages.push(items.slice(i, i + size));
  }
  return pages;
}

// Pack as many fixed-size badges onto each sheet as fit, minimising wasted paper.
function computeLayout(config: BadgeConfig) {
  const paper = PAPER_SIZES[config.paperSize];
  const badgeWidthPt = mmToPt(config.badgeWidthMm);
  const badgeHeightPt = mmToPt(config.badgeHeightMm);
  const contentWidth = paper.widthPt - PAGE_MARGIN_PT * 2;
  const contentHeight = paper.heightPt - PAGE_MARGIN_PT * 2;
  const cols = Math.max(1, Math.floor(contentWidth / badgeWidthPt));
  const rows = Math.max(1, Math.floor(contentHeight / badgeHeightPt));
  return {
    pageSize: [paper.widthPt, paper.heightPt] as [number, number],
    badgeWidthPt,
    badgeHeightPt,
    contentWidth: cols * badgeWidthPt,
    perPage: cols * rows,
  };
}

// fallow-ignore-next-line unused-export
export default function BadgeSheetDocument({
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
          style={{ padding: PAGE_MARGIN_PT, backgroundColor: "#ffffff" }}
        >
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              width: layout.contentWidth,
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

// The live preview renders the template text directly (no participant), so the
// design is shown independent of which attendees are selected for export.
export function BadgePreviewDocument({
  branding,
  config,
}: {
  branding: BadgeBranding;
  config: BadgeConfig;
}) {
  const badgeWidthPt = mmToPt(config.badgeWidthMm);
  const badgeHeightPt = mmToPt(config.badgeHeightMm);

  return (
    <Document>
      <Page size={[badgeWidthPt, badgeHeightPt]}>
        <Badge
          branding={branding}
          config={{ ...config, cutGuides: false }}
          widthPt={badgeWidthPt}
          heightPt={badgeHeightPt}
        />
      </Page>
    </Document>
  );
}

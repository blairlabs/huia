import { Document, Line, Page, Svg, View } from "@react-pdf/renderer";
import { printableFaceConfig } from "@/features/printables/badge-layout";
import { presetSheetLayout } from "@/features/printables/preset-sheet-layout";
import { printableKindPreset, type PrintableKindPreset } from "@/shared/printable-kinds";
import { Badge } from "@/features/printables/pdf/badge-pdf";
import { computeBadgeFramePt } from "@/features/printables/badge-frame";
import { registerBadgeFonts } from "@/features/printables/pdf/badge-fonts";
import { mmToPt, PAPER_SIZES } from "@/features/printables/printable-types";
import type {
  BadgeBranding,
  BadgeConfig,
  BadgeParticipant,
} from "@/features/printables/printable-types";
import { chunk } from "@/lib/chunk";

registerBadgeFonts();

function computeLayout(config: BadgeConfig) {
  const paper =
    config.sheetOrientation === "landscape"
      ? {
          widthPt: PAPER_SIZES[config.paperSize].heightPt,
          heightPt: PAPER_SIZES[config.paperSize].widthPt,
        }
      : PAPER_SIZES[config.paperSize];

  const badgeWidthPt = mmToPt(config.badge.widthMm);
  const badgeHeightPt = mmToPt(config.badge.heightMm);
  const { cellWidthPt, cellHeightPt } = computeBadgeFramePt(config, badgeWidthPt, badgeHeightPt);
  const sheetMarginPt = mmToPt(config.sheetMarginMm);
  const gapXPt = mmToPt(config.sheetBadgeGapXMm);
  const gapYPt = mmToPt(config.sheetBadgeGapYMm);
  const contentWidth = paper.widthPt - sheetMarginPt * 2;
  const contentHeight = paper.heightPt - sheetMarginPt * 2;
  const cols = Math.max(1, Math.floor((contentWidth + gapXPt) / (cellWidthPt + gapXPt)));
  const rows = Math.max(1, Math.floor((contentHeight + gapYPt) / (cellHeightPt + gapYPt)));

  return {
    pageSize: [paper.widthPt, paper.heightPt] satisfies [number, number],
    badgeWidthPt,
    badgeHeightPt,
    sheetMarginPt,
    gapXPt,
    gapYPt,
    contentWidth: cols * cellWidthPt + Math.max(0, cols - 1) * gapXPt,
    perPage: cols * rows,
  };
}

function PresetSheetDocument({
  participants,
  branding,
  config,
  preset,
}: {
  participants: BadgeParticipant[];
  branding: BadgeBranding;
  config: BadgeConfig;
  preset: PrintableKindPreset;
}) {
  const layout = presetSheetLayout(preset);
  const faceConfig = printableFaceConfig(config);
  const foldStrokePt = mmToPt(config.cutGuides.strokeWidthMm);

  return (
    <Document>
      {participants.map((participant) => (
        <Page
          key={participant.id}
          size={[layout.pageWidthPt, layout.pageHeightPt]}
          style={{ position: "relative", backgroundColor: "#ffffff" }}
        >
          {layout.faces.map((face) => (
            <View
              key={face.yPt}
              style={{
                position: "absolute",
                left: face.xPt,
                top: face.yPt,
                width: layout.faceWidthPt,
                height: layout.faceHeightPt,
                transformOrigin: "50% 50%",
                transform: face.rotated ? "rotate(180deg)" : undefined,
              }}
            >
              <Badge
                participant={participant}
                branding={branding}
                config={faceConfig}
                widthPt={layout.faceWidthPt}
                heightPt={layout.faceHeightPt}
              />
            </View>
          ))}
          {layout.foldYPt !== null && config.cutGuides.enabled ? (
            <Svg
              viewBox={`0 0 ${layout.pageWidthPt} ${layout.pageHeightPt}`}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: layout.pageWidthPt,
                height: layout.pageHeightPt,
              }}
            >
              <Line
                x1={0}
                y1={layout.foldYPt}
                x2={layout.pageWidthPt}
                y2={layout.foldYPt}
                stroke={config.cutGuides.color}
                strokeWidth={foldStrokePt}
                strokeDasharray={`${foldStrokePt * 8} ${foldStrokePt * 6}`}
              />
            </Svg>
          ) : null}
        </Page>
      ))}
    </Document>
  );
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
  const preset = printableKindPreset(config.kind);

  if (preset) {
    return (
      <PresetSheetDocument
        participants={participants}
        branding={branding}
        config={config}
        preset={preset}
      />
    );
  }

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

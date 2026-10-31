import type {
  BadgeBranding,
  BadgeConfig,
  BadgeCountryFlagLine,
  BadgeHorizontalAlignment,
  BadgeLine,
  BadgeLinePosition,
  BadgeParticipant,
  BadgeTextLine,
} from "@/features/printables/printable-types";
import {
  clampLogoSizeMm,
  mmToPt,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
} from "@/features/printables/printable-types";

import { DEFAULT_LINE_TEXT_COLOR, LINE_FONT_SIZE_MIN_PT } from "@/shared/badge-config";
import { closestBadgeFontWeight } from "@/features/printables/badge-font-assets";
import { interpolate } from "@/shared/template-variables";
import { countryByCode } from "@/shared/country";

export {
  DEFAULT_LINE_TEXT_COLOR,
  LINE_FONT_SIZE_MIN_PT,
  LINE_FONT_SIZE_MAX_PT,
  LINE_FONT_SIZE_STEP_PT,
} from "@/shared/badge-config";

export type BadgeLogoLayout = {
  width: number;
  height: number;
  slotMinHeight: number;
};

export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type EdgeLinePlacement = {
  x: number;
  y: number;
  width: number;
  align: "flex-start" | "center" | "flex-end";
};

export type LineStackMeasurement = {
  width: number;
  height: number;
};

export type SponsorLogoLayout = {
  logoHeight: number;
  maxLogoWidth: number;
  gap: number;
  rows: number;
  visibleCount: number;
  width: number;
  height: number;
  rect: Rect | null;
};

export function alignmentToFlex(
  alignment: BadgeHorizontalAlignment,
): "flex-start" | "center" | "flex-end" {
  if (alignment === "left") return "flex-start";

  if (alignment === "right") return "flex-end";

  return "center";
}

export function alignedX({
  alignment,
  padding,
  widthPt,
  blockWidth,
}: {
  alignment: BadgeHorizontalAlignment;
  padding: number;
  widthPt: number;
  blockWidth: number;
}): number {
  const availableWidth = Math.max(0, widthPt - padding * 2);

  if (alignment === "center") return padding + Math.max(0, (availableWidth - blockWidth) / 2);

  if (alignment === "right") return widthPt - padding - blockWidth;

  return padding;
}

function contentTopInset({
  padding,
  accentHeightPt,
  hasAccent,
}: {
  padding: number;
  accentHeightPt: number;
  hasAccent: boolean;
}): number {
  return padding + (hasAccent ? accentHeightPt : 0);
}

function primaryLogoLayout({
  widthPt,
  padding,
  hasLogo,
  logoHeightPt,
}: {
  widthPt: number;
  padding: number;
  hasLogo: boolean;
  logoHeightPt: number;
}): BadgeLogoLayout {
  const availableWidth = Math.max(0, widthPt - padding * 2);
  const logoWidth = Math.min(availableWidth * 0.62, 180);

  return {
    width: logoWidth,
    height: logoHeightPt,
    slotMinHeight: hasLogo ? logoHeightPt : 0,
  };
}

function estimateLineWidth(text: string, fontSize: number): number {
  if (text.length === 0) return 0;

  return text.length * fontSize * 0.54;
}

function estimateLineHeight(fontSize: number): number {
  return fontSize * 1.1;
}

export type LineRegionAlign = "flex-start" | "center" | "flex-end";

export type BadgeTextItem = {
  kind: "text";
  key: string;
  value: string;
  alignSelf: LineRegionAlign;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  color: string;
  textAlign: BadgeHorizontalAlignment;
  widthPt: number;
  heightPt: number;
};

export type BadgeCountryFlagItem = {
  kind: "countryFlag";
  key: string;
  code: string | null;
  alignSelf: LineRegionAlign;
  widthPt: number;
  heightPt: number;
};

export type BadgeRegionItem = BadgeTextItem | BadgeCountryFlagItem;

export type BadgeLineRegion = {
  x: number;
  y: number;
  width: number;
  height?: number;
  align: LineRegionAlign;
  gapPt: number;
  items: BadgeRegionItem[];
};

const PLACEHOLDER_FLAG_ASPECT_RATIO = 1.5;

function lineKey(line: BadgeLine): string {
  return `${line.id}:${line.order}`;
}

function textItem(
  line: BadgeTextLine,
  participant: BadgeParticipant | undefined,
  textWidthPt: number,
): BadgeTextItem | null {
  const value = resolveBadgeLine(line.template, participant);

  if (!value) return null;
  const fontSize = fitLineFontSize(value, line.fontSizePt, textWidthPt + 28);

  return {
    kind: "text",
    key: lineKey(line),
    value,
    alignSelf: alignmentToFlex(line.horizontalAlignment),
    fontFamily: line.fontFamily,
    fontSize,
    fontWeight: closestBadgeFontWeight(line.fontFamily, line.fontWeight),
    color: line.textColor || DEFAULT_LINE_TEXT_COLOR,
    textAlign: line.horizontalAlignment,
    widthPt: estimateLineWidth(value, fontSize),
    heightPt: estimateLineHeight(fontSize),
  };
}

function countryFlagItem(
  line: BadgeCountryFlagLine,
  participant: BadgeParticipant | undefined,
  textWidthPt: number,
): BadgeCountryFlagItem | null {
  const code = participant ? participant.flagCodesByKey[line.fieldKey] : null;

  if (code === undefined) return null;

  const aspectRatio =
    (code ? countryByCode(code)?.aspectRatio : undefined) ?? PLACEHOLDER_FLAG_ASPECT_RATIO;

  const heightPt = Math.min(mmToPt(line.heightMm), textWidthPt / aspectRatio);

  if (heightPt <= 0) return null;

  return {
    kind: "countryFlag",
    key: lineKey(line),
    code,
    alignSelf: alignmentToFlex(line.horizontalAlignment),
    widthPt: heightPt * aspectRatio,
    heightPt,
  };
}

function regionItem(
  line: BadgeLine,
  participant: BadgeParticipant | undefined,
  textWidthPt: number,
): BadgeRegionItem | null {
  return line.kind === "countryFlag"
    ? countryFlagItem(line, participant, textWidthPt)
    : textItem(line, participant, textWidthPt);
}

function stackHeight(items: BadgeRegionItem[], gapPt: number): number {
  return (
    items.reduce((total, item) => total + item.heightPt, 0) + Math.max(0, items.length - 1) * gapPt
  );
}

function shrinkFlagsToFit(
  items: BadgeRegionItem[],
  gapPt: number,
  maxHeightPt: number,
): BadgeRegionItem[] {
  const flagHeight = items.reduce(
    (total, item) => total + (item.kind === "countryFlag" ? item.heightPt : 0),
    0,
  );

  const overflow = stackHeight(items, gapPt) - maxHeightPt;

  if (flagHeight === 0 || overflow <= 0) return items;
  const scale = Math.max(0, (flagHeight - overflow) / flagHeight);

  return items.flatMap((item): BadgeRegionItem[] => {
    if (item.kind !== "countryFlag") return [item];

    if (scale === 0) return [];

    return [{ ...item, widthPt: item.widthPt * scale, heightPt: item.heightPt * scale }];
  });
}

export function resolveRegionItems({
  lines,
  participant,
  textWidthPt,
  gapPt,
  maxHeightPt,
}: {
  lines: BadgeLine[];
  participant?: BadgeParticipant;
  textWidthPt: number;
  gapPt: number;
  maxHeightPt: number;
}): BadgeRegionItem[] {
  const items = lines.flatMap((line) => regionItem(line, participant, textWidthPt) ?? []);

  return shrinkFlagsToFit(items, gapPt, maxHeightPt);
}

function measureRegionItems(items: BadgeRegionItem[], gapPt: number): LineStackMeasurement {
  return {
    width: items.reduce((widest, item) => Math.max(widest, item.widthPt), 0),
    height: stackHeight(items, gapPt),
  };
}

function sponsorBlockHeight(rowCount: number, logoH: number, gap: number) {
  return rowCount * logoH + Math.max(0, rowCount - 1) * gap;
}

function constrainSponsorLogos({
  count,
  rows,
  logosPerRow,
  logoHeight,
  availableHeight,
  gap,
}: {
  count: number;
  rows: number;
  logosPerRow: number;
  logoHeight: number;
  availableHeight: number;
  gap: number;
}) {
  if (sponsorBlockHeight(rows, logoHeight, gap) <= availableHeight) {
    return { effectiveCount: count, effectiveRows: rows, effectiveLogoHeight: logoHeight };
  }

  const maxRowsAtFullHeight = Math.floor((availableHeight + gap) / (logoHeight + gap));
  let effectiveCount = count;
  let effectiveLogoHeight = logoHeight;
  let effectiveRows = rows;

  if (maxRowsAtFullHeight >= 1) {
    effectiveRows = Math.min(rows, maxRowsAtFullHeight);
    effectiveCount = Math.min(count, effectiveRows * logosPerRow);
  } else {
    effectiveRows = 1;
    effectiveCount = Math.min(count, logosPerRow);
    effectiveLogoHeight = Math.min(logoHeight, availableHeight);
  }

  effectiveRows = Math.ceil(effectiveCount / logosPerRow);

  if (sponsorBlockHeight(effectiveRows, effectiveLogoHeight, gap) > availableHeight) {
    effectiveLogoHeight = (availableHeight - Math.max(0, effectiveRows - 1) * gap) / effectiveRows;
  }

  return { effectiveCount, effectiveRows, effectiveLogoHeight };
}

function hasSponsorLogoSpace(count: number, availableWidth: number, availableHeight: number) {
  return count > 0 && availableWidth > 0 && availableHeight > 0;
}

function emptySponsorLogoLayout({
  logoHeight,
  maxLogoWidth,
  gap,
}: {
  logoHeight: number;
  maxLogoWidth: number;
  gap: number;
}): SponsorLogoLayout {
  return {
    logoHeight,
    maxLogoWidth,
    gap,
    rows: 0,
    visibleCount: 0,
    width: 0,
    height: 0,
    rect: null,
  };
}

function sponsorLogoLayout({
  widthPt,
  heightPt,
  padding,
  count,
  logoHeightPt,
  sponsorLogoGapMm,
  sponsorLogoAlignment,
}: {
  widthPt: number;
  heightPt: number;
  padding: number;
  count: number;
  logoHeightPt: number;
  sponsorLogoGapMm: number;
  sponsorLogoAlignment: BadgeHorizontalAlignment;
}): SponsorLogoLayout {
  const logoHeight = logoHeightPt;
  const maxLogoWidth = widthPt * 0.28;
  const gap = mmToPt(sponsorLogoGapMm);
  const availableWidth = Math.max(0, widthPt - padding * 2);
  const availableHeight = Math.max(0, heightPt - padding * 2);

  if (!hasSponsorLogoSpace(count, availableWidth, availableHeight)) {
    return emptySponsorLogoLayout({ logoHeight, maxLogoWidth, gap });
  }

  const logoSlotWidth = Math.min(maxLogoWidth, availableWidth);

  const logosPerRow =
    logoSlotWidth > 0 ? Math.max(1, Math.floor((availableWidth + gap) / (logoSlotWidth + gap))) : 1;

  const rows = Math.ceil(count / logosPerRow);

  const { effectiveCount, effectiveRows, effectiveLogoHeight } = constrainSponsorLogos({
    count,
    rows,
    logosPerRow,
    logoHeight,
    availableHeight,
    gap,
  });

  const lastRowCount = effectiveCount - (effectiveRows - 1) * logosPerRow;
  const widestRowCount = effectiveRows > 1 ? logosPerRow : lastRowCount;

  const blockWidth = Math.min(
    availableWidth,
    widestRowCount * logoSlotWidth + Math.max(0, widestRowCount - 1) * gap,
  );

  const blockHeight = sponsorBlockHeight(effectiveRows, effectiveLogoHeight, gap);

  return {
    logoHeight: effectiveLogoHeight,
    maxLogoWidth,
    gap,
    rows: effectiveRows,
    visibleCount: effectiveCount,
    width: blockWidth,
    height: blockHeight,
    rect: {
      x: alignedX({ alignment: sponsorLogoAlignment, padding, widthPt, blockWidth }),
      y: heightPt - padding - blockHeight,
      width: blockWidth,
      height: blockHeight,
    },
  };
}

function edgeLineY(
  edge: "top" | "bottom",
  topInset: number,
  bottomInset: number,
  heightPt: number,
  lineStackHeight: number,
): number {
  return edge === "top" ? topInset : heightPt - bottomInset - lineStackHeight;
}

function shouldUseLeftSide(
  horizontalAlignment: BadgeHorizontalAlignment,
  obstacle: Rect,
  widthPt: number,
): boolean {
  const isObstacleOnRight = obstacle.x + obstacle.width / 2 > widthPt / 2;

  return horizontalAlignment === "right" || (horizontalAlignment === "center" && isObstacleOnRight);
}

function obstacleSideX(
  useLeftSide: boolean,
  padding: number,
  obstacle: Rect,
  obstacleGapPt: number,
): number {
  return useLeftSide ? padding : obstacle.x + obstacle.width + obstacleGapPt;
}

function obstacleSideWidth(
  sideX: number,
  padding: number,
  widthPt: number,
  obstacle: Rect,
  obstacleGapPt: number,
): number {
  if (sideX === padding) {
    return Math.max(0, obstacle.x - obstacleGapPt - padding);
  }

  return Math.max(0, widthPt - padding - sideX);
}

function sidePlacementAlign(
  horizontalAlignment: BadgeHorizontalAlignment,
  preferredAlign: "flex-start" | "center" | "flex-end",
  sideX: number,
  padding: number,
): "flex-start" | "center" | "flex-end" {
  if (horizontalAlignment === "center") return preferredAlign;

  return sideX === padding ? "flex-end" : "flex-start";
}

function belowObstacleY(
  edge: "top" | "bottom",
  topInset: number,
  obstacle: Rect,
  obstacleGapPt: number,
  lineStackHeight: number,
): number {
  if (edge === "top") return obstacle.y + obstacle.height + obstacleGapPt;

  return Math.max(topInset, obstacle.y - obstacleGapPt - lineStackHeight);
}

export function edgeLinePlacement({
  edge,
  widthPt,
  heightPt,
  padding,
  topInset = padding,
  bottomInset = padding,
  obstacle,
  lineStackWidth,
  lineStackHeight,
  logoTextGapMm,
  horizontalAlignment,
}: {
  edge: "top" | "bottom";
  widthPt: number;
  heightPt: number;
  padding: number;
  topInset?: number;
  bottomInset?: number;
  obstacle: Rect | null;
  lineStackWidth: number;
  lineStackHeight: number;
  logoTextGapMm: number;
  horizontalAlignment: BadgeHorizontalAlignment;
}): EdgeLinePlacement {
  const innerWidth = Math.max(0, widthPt - padding * 2);
  const minRequiredWidth = Math.max(48, Math.min(lineStackWidth, innerWidth));
  const obstacleGapPt = mmToPt(logoTextGapMm);
  const preferredAlign = alignmentToFlex(horizontalAlignment);

  if (!obstacle) {
    return {
      x: padding,
      y: edgeLineY(edge, topInset, bottomInset, heightPt, lineStackHeight),
      width: innerWidth,
      align: preferredAlign,
    };
  }

  const useLeftSide = shouldUseLeftSide(horizontalAlignment, obstacle, widthPt);
  const sideX = obstacleSideX(useLeftSide, padding, obstacle, obstacleGapPt);
  const sideWidth = obstacleSideWidth(sideX, padding, widthPt, obstacle, obstacleGapPt);

  if (sideWidth >= minRequiredWidth) {
    return {
      x: sideX,
      y: edgeLineY(edge, topInset, bottomInset, heightPt, lineStackHeight),
      width: sideWidth,
      align: sidePlacementAlign(horizontalAlignment, preferredAlign, sideX, padding),
    };
  }

  return {
    x: padding,
    y: belowObstacleY(edge, topInset, obstacle, obstacleGapPt, lineStackHeight),
    width: innerWidth,
    align: preferredAlign,
  };
}

export type BadgeLayout = {
  padding: number;
  topInset: number;
  hasAccent: boolean;
  hasPrimaryLogo: boolean;
  logo: BadgeLogoLayout;
  logoObstacle: Rect | null;
  sponsors: SponsorLogoLayout;
  regions: {
    top: BadgeLineRegion;
    middle: BadgeLineRegion;
    bottom: BadgeLineRegion;
  };
};

function buildPrimaryLogoObstacle({
  hasPrimaryLogo,
  config,
  widthPt,
  padding,
  topInset,
  logo,
}: {
  hasPrimaryLogo: boolean;
  config: BadgeConfig;
  widthPt: number;
  padding: number;
  topInset: number;
  logo: BadgeLogoLayout;
}): Rect | null {
  if (!hasPrimaryLogo) return null;

  return {
    x: alignedX({
      alignment: config.orgLogoAlignment,
      padding,
      widthPt,
      blockWidth: logo.width,
    }),
    y: topInset,
    width: logo.width,
    height: logo.height,
  };
}

function primaryLogoVisible(config: BadgeConfig, branding: BadgeBranding): boolean {
  return config.showLogo && Boolean(branding.logoUrl);
}

function edgeHorizontalAlignment(
  lines: BadgeLine[],
  fallback: BadgeHorizontalAlignment,
): BadgeHorizontalAlignment {
  return lines[0]?.horizontalAlignment ?? fallback;
}

function buildEdgePlacements({
  config,
  widthPt,
  heightPt,
  padding,
  topInset,
  logoObstacle,
  sponsors,
  topStack,
  bottomStack,
  topLines,
  bottomLines,
}: {
  config: BadgeConfig;
  widthPt: number;
  heightPt: number;
  padding: number;
  topInset: number;
  logoObstacle: Rect | null;
  sponsors: SponsorLogoLayout;
  topStack: LineStackMeasurement;
  bottomStack: LineStackMeasurement;
  topLines: BadgeLine[];
  bottomLines: BadgeLine[];
}) {
  const topPlacement = edgeLinePlacement({
    edge: "top",
    widthPt,
    heightPt,
    padding,
    topInset,
    obstacle: logoObstacle,
    lineStackWidth: topStack.width,
    lineStackHeight: topStack.height,
    logoTextGapMm: config.orgLogoTextGapMm,
    horizontalAlignment: edgeHorizontalAlignment(topLines, "left"),
  });

  const bottomPlacement = edgeLinePlacement({
    edge: "bottom",
    widthPt,
    heightPt,
    padding,
    topInset,
    obstacle: sponsors.rect,
    lineStackWidth: bottomStack.width,
    lineStackHeight: bottomStack.height,
    logoTextGapMm: config.sponsorLogoTextGapMm,
    horizontalAlignment: edgeHorizontalAlignment(bottomLines, "right"),
  });

  return { topPlacement, bottomPlacement };
}

export function computeBadgeLayout({
  config,
  branding,
  widthPt,
  heightPt,
  participant,
}: {
  config: BadgeConfig;
  branding: BadgeBranding;
  widthPt: number;
  heightPt: number;
  participant?: BadgeParticipant;
}): BadgeLayout {
  const padding = mmToPt(config.badge.contentPaddingMm);
  const accentHeightPt = mmToPt(config.accentHeightMm);
  const hasAccent = config.accentEnabled && Boolean(branding.accentColor);
  const topInset = contentTopInset({ padding, accentHeightPt, hasAccent });
  const hasPrimaryLogo = primaryLogoVisible(config, branding);
  const innerWidth = Math.max(0, widthPt - padding * 2);
  const innerHeight = Math.max(0, heightPt - topInset - padding);
  const gapPt = mmToPt(config.lineGapMm);

  const logo = primaryLogoLayout({
    widthPt,
    padding,
    hasLogo: hasPrimaryLogo,
    logoHeightPt: mmToPt(clampLogoSizeMm(config.orgLogoHeightMm, ORG_LOGO_SIZE_MAX_MM)),
  });

  const topLines = linesForPosition(config.lines, "top");
  const middleLines = linesForPosition(config.lines, "middle");
  const bottomLines = linesForPosition(config.lines, "bottom");

  const itemsFor = (lines: BadgeLine[], textWidthPt: number) =>
    resolveRegionItems({ lines, participant, textWidthPt, gapPt, maxHeightPt: innerHeight });

  const logoObstacle = buildPrimaryLogoObstacle({
    hasPrimaryLogo,
    config,
    widthPt,
    padding,
    topInset,
    logo,
  });

  const sponsors = sponsorLogoLayout({
    widthPt,
    heightPt,
    padding,
    count: config.showSponsorLogos ? branding.sponsorLogoUrls.length : 0,
    logoHeightPt: mmToPt(clampLogoSizeMm(config.sponsorLogoHeightMm, SPONSOR_LOGO_SIZE_MAX_MM)),
    sponsorLogoGapMm: config.sponsorLogoGapMm,
    sponsorLogoAlignment: config.sponsorLogoAlignment,
  });

  const { topPlacement, bottomPlacement } = buildEdgePlacements({
    config,
    widthPt,
    heightPt,
    padding,
    topInset,
    logoObstacle,
    sponsors,
    topStack: measureRegionItems(itemsFor(topLines, innerWidth), gapPt),
    bottomStack: measureRegionItems(itemsFor(bottomLines, innerWidth), gapPt),
    topLines,
    bottomLines,
  });

  const edgeRegion = (lines: BadgeLine[], placement: EdgeLinePlacement): BadgeLineRegion => ({
    x: placement.x,
    y: placement.y,
    width: placement.width,
    align: placement.align,
    gapPt,
    items: itemsFor(lines, placement.width),
  });

  return {
    padding,
    topInset,
    hasAccent,
    hasPrimaryLogo,
    logo,
    logoObstacle,
    sponsors,
    regions: {
      top: edgeRegion(topLines, topPlacement),
      middle: {
        x: padding,
        y: topInset,
        width: innerWidth,
        height: innerHeight,
        align: "center",
        gapPt,
        items: itemsFor(middleLines, innerWidth),
      },
      bottom: edgeRegion(bottomLines, bottomPlacement),
    },
  };
}

export function resolveBadgeLine(
  template: string,
  participant: BadgeParticipant | undefined,
): string {
  if (!participant) return template;

  return interpolate(template, {
    ...participant.answersByKey,
    name: participant.name,
    email: participant.email ?? "",
  });
}

export function fitLineFontSize(text: string, baseSize: number, widthPt: number): number {
  const usableWidth = widthPt - 28;
  const estimated = usableWidth / (Math.max(text.length, 1) * 0.54);

  return Math.max(LINE_FONT_SIZE_MIN_PT, Math.min(baseSize, estimated));
}

function linesForPosition(lines: BadgeLine[], position: BadgeLinePosition): BadgeLine[] {
  return lines.filter((line) => line.position === position).toSorted((a, b) => a.order - b.order);
}

export function printableFaceConfig(config: BadgeConfig): BadgeConfig {
  if (config.kind === "badge") return config;

  return { ...config, cutGuides: { ...config.cutGuides, enabled: false } };
}

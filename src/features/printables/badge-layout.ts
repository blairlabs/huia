import type {
  BadgeBranding,
  BadgeConfig,
  BadgeHorizontalAlignment,
  BadgeLine,
  BadgeLinePosition,
  BadgeParticipant,
} from "@/features/printables/printable-types";
import {
  clampLogoSizeMm,
  mmToPt,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
} from "@/features/printables/printable-types";

import { LINE_FONT_SIZE_MIN_PT } from "@/shared/badge-config";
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

export function lineFontSizePt(line: BadgeLine): number {
  return line.fontSizePt;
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

export function measureLineStack({
  lines,
  values,
  widthPt,
  lineGapMm,
}: {
  lines: BadgeLine[];
  values: string[];
  widthPt: number;
  lineGapMm: number;
}): LineStackMeasurement {
  const lineGapPt = mmToPt(lineGapMm);
  let maxWidth = 0;
  let totalHeight = 0;
  let renderedLines = 0;

  lines.forEach((line, index) => {
    const value = values[index];

    if (!value) return;

    const fontSize = fitLineFontSize(value, lineFontSizePt(line), widthPt);
    maxWidth = Math.max(maxWidth, estimateLineWidth(value, fontSize));
    totalHeight += estimateLineHeight(fontSize);
    renderedLines += 1;
  });

  return {
    width: maxWidth,
    height: totalHeight + Math.max(0, renderedLines - 1) * lineGapPt,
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
  topLines: BadgeLine[];
  middleLines: BadgeLine[];
  bottomLines: BadgeLine[];
  sponsors: SponsorLogoLayout;
  topPlacement: EdgeLinePlacement;
  bottomPlacement: EdgeLinePlacement;
  flag: FlagPlacement | null;
};

function measurePositionedLineStack({
  lines,
  position,
  widthPt,
  lineGapMm,
  participant,
}: {
  lines: BadgeLine[];
  position: BadgeLinePosition;
  widthPt: number;
  lineGapMm: number;
  participant?: BadgeParticipant;
}) {
  const positionedLines = linesForPosition(lines, position);
  const values = positionedLines.map((line) => resolveBadgeLine(line.template, participant));
  const stack = measureLineStack({ lines: positionedLines, values, widthPt, lineGapMm });

  return { positionedLines, stack };
}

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

  const logo = primaryLogoLayout({
    widthPt,
    padding,
    hasLogo: hasPrimaryLogo,
    logoHeightPt: mmToPt(clampLogoSizeMm(config.orgLogoHeightMm, ORG_LOGO_SIZE_MAX_MM)),
  });

  const { positionedLines: topLines, stack: topStack } = measurePositionedLineStack({
    lines: config.lines,
    position: "top",
    widthPt,
    lineGapMm: config.lineGapMm,
    participant,
  });

  const { positionedLines: middleLines, stack: middleStack } = measurePositionedLineStack({
    lines: config.lines,
    position: "middle",
    widthPt: widthPt - padding * 2,
    lineGapMm: config.lineGapMm,
    participant,
  });

  const flagGapPt = middleStack.height > 0 ? mmToPt(FLAG_TEXT_GAP_MM) : 0;

  const flag = flagPlacement({
    config,
    participant,
    availableWidthPt: widthPt - padding * 2,
    availableHeightPt: heightPt - topInset - padding - middleStack.height - flagGapPt,
    gapPt: flagGapPt,
  });

  const { positionedLines: bottomLines, stack: bottomStack } = measurePositionedLineStack({
    lines: config.lines,
    position: "bottom",
    widthPt,
    lineGapMm: config.lineGapMm,
    participant,
  });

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
    topStack,
    bottomStack,
    topLines,
    bottomLines,
  });

  return {
    padding,
    topInset,
    hasAccent,
    hasPrimaryLogo,
    logo,
    logoObstacle,
    topLines,
    middleLines,
    bottomLines,
    sponsors,
    topPlacement,
    bottomPlacement,
    flag,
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

export function linesForPosition(lines: BadgeLine[], position: BadgeLinePosition): BadgeLine[] {
  return lines.filter((line) => line.position === position).toSorted((a, b) => a.order - b.order);
}

const FLAG_TEXT_GAP_MM = 4;
const PLACEHOLDER_FLAG_ASPECT_RATIO = 1.5;

export type FlagPlacement = {
  code: string | null;
  widthPt: number;
  heightPt: number;
  gapPt: number;
};

function flagPlacement({
  config,
  participant,
  availableWidthPt,
  availableHeightPt,
  gapPt,
}: {
  config: BadgeConfig;
  participant?: BadgeParticipant;
  availableWidthPt: number;
  availableHeightPt: number;
  gapPt: number;
}): FlagPlacement | null {
  if (!config.flagFieldKey) return null;
  const code = participant ? participant.flagCodesByKey[config.flagFieldKey] : null;

  if (code === undefined) return null;

  const aspectRatio =
    (code ? countryByCode(code)?.aspectRatio : undefined) ?? PLACEHOLDER_FLAG_ASPECT_RATIO;

  const heightPt = Math.min(
    mmToPt(config.flagHeightMm),
    availableWidthPt / aspectRatio,
    availableHeightPt,
  );

  if (heightPt <= 0) return null;

  return { code, widthPt: heightPt * aspectRatio, heightPt, gapPt };
}

export function printableFaceConfig(config: BadgeConfig): BadgeConfig {
  if (config.kind === "badge") return config;

  return { ...config, cutGuides: { ...config.cutGuides, enabled: false } };
}

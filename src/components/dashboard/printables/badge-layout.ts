import type { BadgeLine, BadgeLinePosition, BadgeParticipant } from "./types";
import { mmToPt } from "./types";

export const DEFAULT_LINE_TEXT_COLOR = "#18181b";
export const LINE_FONT_SIZE_MIN_MM = 2;
export const LINE_FONT_SIZE_MAX_MM = 18;
export const LINE_FONT_SIZE_STEP_MM = 0.5;

const LEGACY_LINE_SIZE_PT: Record<string, number> = {
  xs: 7,
  sm: 8.5,
  md: 11,
  lg: 16,
  xl: 24,
};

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
  align: "flex-start" | "flex-end";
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
  width: number;
  height: number;
  rect: Rect | null;
};

export function legacyLineSizeToMm(size: string | undefined): number {
  const fontSizePt = size ? LEGACY_LINE_SIZE_PT[size] : LEGACY_LINE_SIZE_PT.md;
  return Math.round((fontSizePt / 2.834645669) * 10) / 10;
}

export function lineFontSizePt(line: BadgeLine): number {
  return mmToPt(line.fontSizeMm);
}

export function contentTopInset({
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

export function primaryLogoLayout({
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

export function estimateLineWidth(text: string, fontSize: number): number {
  if (text.length === 0) return 0;
  return text.length * fontSize * 0.54;
}

export function estimateLineHeight(fontSize: number): number {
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

export function sponsorLogoLayout({
  widthPt,
  heightPt,
  padding,
  count,
  logoHeightPt,
  sponsorLogoGapMm,
}: {
  widthPt: number;
  heightPt: number;
  padding: number;
  count: number;
  logoHeightPt: number;
  sponsorLogoGapMm: number;
}): SponsorLogoLayout {
  const logoHeight = logoHeightPt;
  const maxLogoWidth = widthPt * 0.28;
  const gap = mmToPt(sponsorLogoGapMm);
  const availableWidth = Math.max(0, widthPt - padding * 2);

  if (count === 0) {
    return { logoHeight, maxLogoWidth, gap, rows: 0, width: 0, height: 0, rect: null };
  }

  const logoSlotWidth = Math.min(maxLogoWidth, availableWidth);
  const logosPerRow =
    logoSlotWidth > 0 ? Math.max(1, Math.floor((availableWidth + gap) / (logoSlotWidth + gap))) : 1;
  const rows = Math.ceil(count / logosPerRow);
  const lastRowCount = count - (rows - 1) * logosPerRow;
  const widestRowCount = rows > 1 ? logosPerRow : lastRowCount;
  const blockWidth = Math.min(
    availableWidth,
    widestRowCount * logoSlotWidth + Math.max(0, widestRowCount - 1) * gap,
  );
  const blockHeight = rows * logoHeight + Math.max(0, rows - 1) * gap;

  return {
    logoHeight,
    maxLogoWidth,
    gap,
    rows,
    width: blockWidth,
    height: blockHeight,
    rect: {
      x: padding,
      y: heightPt - padding - blockHeight,
      width: blockWidth,
      height: blockHeight,
    },
  };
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
  obstacleGapMm,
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
  obstacleGapMm: number;
}): EdgeLinePlacement {
  const innerWidth = Math.max(0, widthPt - padding * 2);
  const minRequiredWidth = Math.max(48, Math.min(lineStackWidth, innerWidth));
  const obstacleGapPt = mmToPt(obstacleGapMm);

  if (!obstacle) {
    return {
      x: padding,
      y: edge === "top" ? topInset : heightPt - bottomInset - lineStackHeight,
      width: innerWidth,
      align: edge === "top" ? "flex-start" : "flex-end",
    };
  }

  const sideX = obstacle.x + obstacle.width + obstacleGapPt;
  const sideWidth = Math.max(0, widthPt - padding - sideX);

  if (sideWidth >= minRequiredWidth) {
    return {
      x: sideX,
      y: edge === "top" ? topInset : heightPt - bottomInset - lineStackHeight,
      width: sideWidth,
      align: "flex-end",
    };
  }

  return {
    x: padding,
    y:
      edge === "top"
        ? obstacle.y + obstacle.height + obstacleGapPt
        : Math.max(topInset, obstacle.y - obstacleGapPt - lineStackHeight),
    width: innerWidth,
    align: edge === "top" ? "flex-start" : "flex-end",
  };
}

function variableValue(key: string, participant: BadgeParticipant): string {
  if (key === "name") return participant.name;
  if (key === "email") return participant.email ?? "";
  return participant.answersByKey[key] ?? "";
}

// Without a participant (the live preview) the raw template text is rendered
// directly, so the design shows its variables rather than any attendee's data.
export function resolveBadgeLine(
  template: string,
  participant: BadgeParticipant | undefined,
): string {
  if (!participant) return template;
  return template.replace(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g, (_, key: string) =>
    variableValue(key, participant),
  );
}

export function fitLineFontSize(text: string, baseSize: number, widthPt: number): number {
  const usableWidth = widthPt - 28;
  const estimated = usableWidth / (Math.max(text.length, 1) * 0.54);
  return Math.max(6, Math.min(baseSize, estimated));
}

export function linesForPosition(lines: BadgeLine[], position: BadgeLinePosition): BadgeLine[] {
  return lines.filter((line) => line.position === position).sort((a, b) => a.order - b.order);
}

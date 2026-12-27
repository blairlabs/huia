import type {
  BadgeBranding,
  BadgeConfig,
  BadgeImage,
  BadgeLine,
  BadgeLinePosition,
  BadgeParticipant,
} from "@/features/badges/badge-types";
import {
  clampLogoSizeMm,
  mmToPt,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
} from "@/features/badges/badge-types";
import {
  resolveBadgeFontFamily,
  resolveBadgeFontWeight,
} from "@/features/badges/badge-text-metrics";
import type {
  BadgeFontRun,
  BadgeTextMeasurer,
  BadgeTextMetrics,
  BadgeTextRequest,
  BadgeTextStyle,
} from "@/features/badges/badge-text-metrics";
import { DEFAULT_LINE_TEXT_COLOR, LINE_FONT_SIZE_MIN_PT } from "@/shared/badge-config";
import { badgeAccentHeightMm, badgeSpacingMm, LOGO_SIZE_MIN_MM } from "@/shared/badge-geometry";
import { interpolate } from "@/shared/template-variables";

export {
  DEFAULT_BADGE_FONT_FAMILY,
  DEFAULT_LINE_TEXT_COLOR,
  LINE_FONT_SIZE_MIN_PT,
  LINE_FONT_SIZE_MAX_PT,
  LINE_FONT_SIZE_STEP_PT,
} from "@/shared/badge-config";

/** Rectangle in PostScript points. */
export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** An image placed on the badge at a badge-local rectangle in points. */
export type BadgePlacedImage = {
  key: string;
  src: string;
  rect: Rect;
};

/**
 * A laid-out badge text line, with vertical and horizontal positions in points
 * relative to the badge origin.
 */
export type BadgeText = BadgeTextStyle & {
  key: string;
  text: string;
  fontRuns: BadgeFontRun[];
  color: string;
  baselineY: number;
  lineTopY: number;
  centerX: number;
};

/** Complete computed badge geometry in PostScript points. */
export type BadgeLayout = {
  widthPt: number;
  heightPt: number;
  accent: { rect: Rect; color: string } | null;
  orgLogo: BadgePlacedImage | null;
  sponsorLogos: BadgePlacedImage[];
  texts: BadgeText[];
};

const SPONSOR_BLOCK_SHARE_OF_CONTENT = 0.3;
const SPONSOR_SHRINK_STEP = 0.9;

type Size = { width: number; height: number };

type FittedLine = { style: BadgeTextStyle; metrics: BadgeTextMetrics };

type PlacedSponsorLogos = { logos: BadgePlacedImage[]; top: number };

type PreparedLine = {
  key: string;
  text: string;
  fontRuns: BadgeFontRun[];
  style: BadgeTextStyle;
  color: string;
  metrics: BadgeTextMetrics;
};

type ContentBox = {
  top: number;
  bottom: number;
  width: number;
  centerX: number;
};

type StackEdge = { position: number; occupied: boolean };

function startBelow(edge: StackEdge, spacing: number): number {
  return edge.occupied ? edge.position + spacing : edge.position;
}

function endAbove(edge: StackEdge, spacing: number): number {
  return edge.occupied ? edge.position - spacing : edge.position;
}

/**
 * Interpolate a line template with the participant's name, email, and answers;
 * without a participant, return the trimmed template unchanged.
 */
export function resolveBadgeLine(
  template: string,
  participant: BadgeParticipant | undefined,
): string {
  if (!participant) return template.trim();

  return interpolate(template, {
    ...participant.answersByKey,
    name: participant.name,
    email: participant.email ?? "",
  }).trim();
}

/**
 * Select the lines at a given badge position, sorted ascending by their order.
 */
export function linesForPosition(lines: BadgeLine[], position: BadgeLinePosition): BadgeLine[] {
  return lines.filter((line) => line.position === position).toSorted((a, b) => a.order - b.order);
}

function lineTextStyle(line: BadgeLine): BadgeTextStyle {
  return {
    fontFamily: resolveBadgeFontFamily(line.fontFamily),
    fontWeight: resolveBadgeFontWeight(line.fontFamily, line.fontWeight),
    fontSizePt: line.fontSizePt,
  };
}

/**
 * Build the font and text measurement requests for each configured line across
 * all given participants.
 */
export function badgeTextRequests(
  config: BadgeConfig,
  participants: (BadgeParticipant | undefined)[],
): BadgeTextRequest[] {
  return config.lines.map((line) => {
    const style = lineTextStyle(line);

    return {
      fontFamily: style.fontFamily,
      fontWeight: style.fontWeight,
      texts: participants.map((participant) => resolveBadgeLine(line.template, participant)),
    };
  });
}

function fitLine(
  text: string,
  style: BadgeTextStyle,
  maxWidth: number,
  measure: BadgeTextMeasurer,
): FittedLine {
  const natural = measure.measure(text, style);

  if (natural.widthPt <= maxWidth) return { style, metrics: natural };

  const fittedSize = Math.max(
    LINE_FONT_SIZE_MIN_PT,
    Math.floor(((style.fontSizePt * maxWidth) / natural.widthPt) * 100) / 100,
  );

  const fitted = { ...style, fontSizePt: fittedSize };

  return { style: fitted, metrics: measure.measure(text, fitted) };
}

function prepareLines(
  lines: BadgeLine[],
  participant: BadgeParticipant | undefined,
  maxWidth: number,
  measure: BadgeTextMeasurer,
): PreparedLine[] {
  return lines.flatMap((line) => {
    const naturalStyle = lineTextStyle(line);
    const text = measure.printableText(resolveBadgeLine(line.template, participant), naturalStyle);

    if (!text) return [];

    const { style, metrics } = fitLine(text, naturalStyle, maxWidth, measure);

    return [
      {
        key: `${line.id}:${line.order}`,
        text,
        fontRuns: measure.fontRuns(text, style),
        style,
        color: line.textColor || DEFAULT_LINE_TEXT_COLOR,
        metrics,
      },
    ];
  });
}

function textBlockBaselines(lines: PreparedLine[], top: number, lineGapPt: number): number[] {
  const baselines: number[] = [];

  lines.forEach((line, index) => {
    const previous = lines[index - 1];
    const previousBaseline = baselines[index - 1];

    baselines.push(
      previous && previousBaseline !== undefined
        ? previousBaseline + previous.metrics.descentPt + lineGapPt + line.metrics.capHeightPt
        : top + line.metrics.capHeightPt,
    );
  });

  return baselines;
}

function textBlockHeight(lines: PreparedLine[], lineGapPt: number): number {
  const baselines = textBlockBaselines(lines, 0, lineGapPt);

  return baselines.at(-1) ?? 0;
}

function placeTextBlock(
  lines: PreparedLine[],
  top: number,
  lineGapPt: number,
  content: ContentBox,
): BadgeText[] {
  const baselines = textBlockBaselines(lines, top, lineGapPt);

  return lines.map((line, index) => {
    const baselineY = baselines[index] ?? top;

    return {
      key: line.key,
      text: line.text,
      fontRuns: line.fontRuns,
      fontFamily: line.style.fontFamily,
      fontWeight: line.style.fontWeight,
      fontSizePt: line.style.fontSizePt,
      color: line.color,
      baselineY,
      lineTopY: baselineY - line.metrics.ascentPt,
      centerX: content.centerX,
    };
  });
}

function imageAspectRatio(image: BadgeImage): number {
  return image.widthPx > 0 && image.heightPx > 0 ? image.widthPx / image.heightPx : 1;
}

function fitImage(image: BadgeImage, targetHeight: number, maxWidth: number): Size {
  const aspect = imageAspectRatio(image);
  const width = targetHeight * aspect;

  if (width <= maxWidth) return { width, height: targetHeight };

  return { width: maxWidth, height: maxWidth / aspect };
}

function wrapSponsorRows(
  images: BadgeImage[],
  logoHeight: number,
  maxWidth: number,
  gap: number,
): { image: BadgeImage; size: Size }[][] {
  const rows: { image: BadgeImage; size: Size }[][] = [];
  let rowWidth = 0;

  for (const image of images) {
    const size = fitImage(image, logoHeight, maxWidth);
    const row = rows.at(-1);

    if (row && rowWidth + gap + size.width <= maxWidth) {
      row.push({ image, size });
      rowWidth += gap + size.width;
    } else {
      rows.push([{ image, size }]);
      rowWidth = size.width;
    }
  }

  return rows;
}

function rowsHeight(rowCount: number, logoHeight: number, gap: number): number {
  return rowCount * logoHeight + Math.max(0, rowCount - 1) * gap;
}

function placeSponsorLogos(
  images: BadgeImage[],
  targetHeight: number,
  gap: number,
  content: ContentBox,
): PlacedSponsorLogos {
  if (images.length === 0) return { logos: [], top: content.bottom };

  const budget = (content.bottom - content.top) * SPONSOR_BLOCK_SHARE_OF_CONTENT;
  const minHeight = mmToPt(LOGO_SIZE_MIN_MM);
  let logoHeight = targetHeight;
  let rows = wrapSponsorRows(images, logoHeight, content.width, gap);

  while (
    rowsHeight(rows.length, logoHeight, gap) > budget &&
    logoHeight * SPONSOR_SHRINK_STEP >= minHeight
  ) {
    logoHeight *= SPONSOR_SHRINK_STEP;
    rows = wrapSponsorRows(images, logoHeight, content.width, gap);
  }

  while (rows.length > 1 && rowsHeight(rows.length, logoHeight, gap) > budget) {
    rows = rows.slice(0, -1);
  }

  const top = content.bottom - rowsHeight(rows.length, logoHeight, gap);

  const logos = rows.flatMap((row, rowIndex) => {
    const rowWidth =
      row.reduce((sum, item) => sum + item.size.width, 0) + Math.max(0, row.length - 1) * gap;

    const rowTop = top + rowIndex * (logoHeight + gap);
    let x = content.centerX - rowWidth / 2;

    return row.map(({ image, size }, columnIndex) => {
      const placed = {
        key: `sponsor:${rowIndex}:${columnIndex}`,
        src: image.src,
        rect: {
          x,
          y: rowTop + (logoHeight - size.height) / 2,
          width: size.width,
          height: size.height,
        },
      };

      x += size.width + gap;

      return placed;
    });
  });

  return { logos, top };
}

/**
 * Compute a badge layout in points from the config, branding, participant, and
 * text measurer: text shrinks to fit the content width down to the minimum
 * font size, and the sponsor block is limited to 30% of the content height.
 */
export function computeBadgeLayout({
  config,
  branding,
  participant,
  measure,
}: {
  config: BadgeConfig;
  branding: BadgeBranding;
  participant?: BadgeParticipant;
  measure: BadgeTextMeasurer;
}): BadgeLayout {
  const widthPt = mmToPt(config.badge.widthMm);
  const heightPt = mmToPt(config.badge.heightMm);
  const spacing = mmToPt(badgeSpacingMm(config.badge));
  const lineGapPt = mmToPt(config.lineGapMm);
  const accentColor = config.accentEnabled ? branding.accentColor : undefined;
  const accentHeight = accentColor ? mmToPt(badgeAccentHeightMm(config.badge)) : 0;

  const content: ContentBox = {
    top: accentHeight + spacing,
    bottom: heightPt - spacing,
    width: widthPt - spacing * 2,
    centerX: widthPt / 2,
  };

  let topEdge: StackEdge = { position: content.top, occupied: false };
  let orgLogo: BadgePlacedImage | null = null;

  if (config.showLogo && branding.logo) {
    const logoHeight = mmToPt(clampLogoSizeMm(config.orgLogoHeightMm, ORG_LOGO_SIZE_MAX_MM));
    const size = fitImage(branding.logo, logoHeight, content.width);

    orgLogo = {
      key: "org",
      src: branding.logo.src,
      rect: { x: content.centerX - size.width / 2, y: content.top, ...size },
    };

    topEdge = { position: content.top + size.height, occupied: true };
  }

  const sponsors = placeSponsorLogos(
    config.showSponsorLogos ? branding.sponsorLogos : [],
    mmToPt(clampLogoSizeMm(config.sponsorLogoHeightMm, SPONSOR_LOGO_SIZE_MAX_MM)),
    spacing,
    content,
  );

  let bottomEdge: StackEdge = { position: sponsors.top, occupied: sponsors.logos.length > 0 };
  const texts: BadgeText[] = [];

  const prepare = (position: BadgeLinePosition) =>
    prepareLines(linesForPosition(config.lines, position), participant, content.width, measure);

  const topLines = prepare("top");

  if (topLines.length > 0) {
    const top = startBelow(topEdge, spacing);
    texts.push(...placeTextBlock(topLines, top, lineGapPt, content));
    topEdge = { position: top + textBlockHeight(topLines, lineGapPt), occupied: true };
  }

  const bottomLines = prepare("bottom");

  if (bottomLines.length > 0) {
    const top = endAbove(bottomEdge, spacing) - textBlockHeight(bottomLines, lineGapPt);
    texts.push(...placeTextBlock(bottomLines, top, lineGapPt, content));
    bottomEdge = { position: top, occupied: true };
  }

  const middleLines = prepare("middle");

  if (middleLines.length > 0) {
    const regionTop = startBelow(topEdge, spacing);
    const regionBottom = endAbove(bottomEdge, spacing);
    const blockHeight = textBlockHeight(middleLines, lineGapPt);
    const top = regionTop + Math.max(0, (regionBottom - regionTop - blockHeight) / 2);
    texts.push(...placeTextBlock(middleLines, top, lineGapPt, content));
  }

  return {
    widthPt,
    heightPt,
    accent: accentColor
      ? { rect: { x: 0, y: 0, width: widthPt, height: accentHeight }, color: accentColor }
      : null,
    orgLogo,
    sponsorLogos: sponsors.logos,
    texts,
  };
}

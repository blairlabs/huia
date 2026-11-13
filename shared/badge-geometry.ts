export type PaperSize = "a4" | "a3";

export type SheetOrientation = "portrait" | "landscape";

export type BadgeSize = { widthMm: number; heightMm: number };

export const MIN_BADGE_MM = 30;
export const LOGO_SIZE_MIN_MM = 3;
export const ORG_LOGO_SIZE_MAX_MM = 30;
export const SPONSOR_LOGO_SIZE_MAX_MM = 20;

export const MIN_LINE_GAP_MM = 0;
export const MAX_LINE_GAP_MM = 10;
export const MIN_BADGE_CORNER_RADIUS_MM = 0;
export const MAX_BADGE_CORNER_RADIUS_MM = 50;

export const SHEET_MARGIN_MM = 10;
export const CUT_GUIDE_STROKE_MM = 0.2;

const SPACING_SHARE_OF_SHORT_SIDE = 0.07;
const MIN_SPACING_MM = 4;
const MAX_SPACING_MM = 8;
const ACCENT_SHARE_OF_HEIGHT = 0.05;
const MIN_ACCENT_HEIGHT_MM = 4;
const MAX_ACCENT_HEIGHT_MM = 8;

export const SHEET_MM: Record<PaperSize, { width: number; height: number }> = {
  a4: { width: 210, height: 297 },
  a3: { width: 297, height: 420 },
};

const POINTS_PER_MM = 72 / 25.4;

export function mmToPt(mm: number): number {
  return mm * POINTS_PER_MM;
}

function clampRounded(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function badgeSpacingMm(badge: BadgeSize): number {
  return clampRounded(
    Math.min(badge.widthMm, badge.heightMm) * SPACING_SHARE_OF_SHORT_SIDE,
    MIN_SPACING_MM,
    MAX_SPACING_MM,
  );
}

export function badgeAccentHeightMm(badge: BadgeSize): number {
  return clampRounded(
    badge.heightMm * ACCENT_SHARE_OF_HEIGHT,
    MIN_ACCENT_HEIGHT_MM,
    MAX_ACCENT_HEIGHT_MM,
  );
}

export function sheetDimensionsMm(
  paperSize: PaperSize,
  orientation: SheetOrientation = "portrait",
): { width: number; height: number } {
  const sheet = SHEET_MM[paperSize];

  return orientation === "landscape" ? { width: sheet.height, height: sheet.width } : sheet;
}

export function maxBadgeWidthMm(
  paperSize: PaperSize,
  orientation: SheetOrientation = "portrait",
): number {
  return sheetDimensionsMm(paperSize, orientation).width - 2 * SHEET_MARGIN_MM;
}

export function maxBadgeHeightMm(
  paperSize: PaperSize,
  orientation: SheetOrientation = "portrait",
): number {
  return sheetDimensionsMm(paperSize, orientation).height - 2 * SHEET_MARGIN_MM;
}

export function isBadgeSizeValid(config: {
  paperSize: PaperSize;
  sheetOrientation?: SheetOrientation;
  badge: BadgeSize;
}): boolean {
  const orientation = config.sheetOrientation ?? "portrait";
  const { widthMm, heightMm } = config.badge;

  return (
    Number.isFinite(widthMm) &&
    Number.isFinite(heightMm) &&
    widthMm >= MIN_BADGE_MM &&
    widthMm <= maxBadgeWidthMm(config.paperSize, orientation) &&
    heightMm >= MIN_BADGE_MM &&
    heightMm <= maxBadgeHeightMm(config.paperSize, orientation)
  );
}

export function maxBadgeCornerRadiusMm(badgeWidthMm: number, badgeHeightMm: number): number {
  const widthBound = Number.isFinite(badgeWidthMm) ? badgeWidthMm / 2 : MAX_BADGE_CORNER_RADIUS_MM;

  const heightBound = Number.isFinite(badgeHeightMm)
    ? badgeHeightMm / 2
    : MAX_BADGE_CORNER_RADIUS_MM;

  return Math.max(0, Math.min(MAX_BADGE_CORNER_RADIUS_MM, widthBound, heightBound));
}

export type SheetGrid = {
  sheetWidthMm: number;
  sheetHeightMm: number;
  columns: number;
  rows: number;
  perSheet: number;
  originXMm: number;
  originYMm: number;
};

export function sheetGrid(config: {
  paperSize: PaperSize;
  sheetOrientation: SheetOrientation;
  badge: BadgeSize;
}): SheetGrid {
  const sheet = sheetDimensionsMm(config.paperSize, config.sheetOrientation);
  const { widthMm, heightMm } = config.badge;
  const columns = Math.max(1, Math.floor((sheet.width - 2 * SHEET_MARGIN_MM) / widthMm));
  const rows = Math.max(1, Math.floor((sheet.height - 2 * SHEET_MARGIN_MM) / heightMm));

  return {
    sheetWidthMm: sheet.width,
    sheetHeightMm: sheet.height,
    columns,
    rows,
    perSheet: columns * rows,
    originXMm: (sheet.width - columns * widthMm) / 2,
    originYMm: (sheet.height - rows * heightMm) / 2,
  };
}

export function sheetSlotOriginMm(grid: SheetGrid, badge: BadgeSize, slot: number) {
  const column = slot % grid.columns;
  const row = Math.floor(slot / grid.columns);

  return {
    xMm: grid.originXMm + column * badge.widthMm,
    yMm: grid.originYMm + row * badge.heightMm,
  };
}

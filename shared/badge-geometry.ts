import { z } from "zod";

export const PAPER_SIZES = ["a4", "a3"] as const;

export const paperSizeSchema = z.enum(PAPER_SIZES);

export type PaperSize = z.infer<typeof paperSizeSchema>;

export type SheetOrientation = "portrait" | "landscape";

export const badgeDimensionsSchema = z.object({
  widthMm: z.number(),
  heightMm: z.number(),
});

export type BadgeSize = z.infer<typeof badgeDimensionsSchema>;

export const MIN_BADGE_MM = 30;
export const LOGO_SIZE_MIN_MM = 3;
export const ORG_LOGO_SIZE_MAX_MM = 30;
export const SPONSOR_LOGO_SIZE_MAX_MM = 20;

export const MIN_LINE_GAP_MM = 0;
export const MAX_LINE_GAP_MM = 10;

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

function sheetDimensionsMm(
  paperSize: PaperSize,
  orientation: SheetOrientation,
): { width: number; height: number } {
  const sheet = SHEET_MM[paperSize];

  return orientation === "landscape" ? { width: sheet.height, height: sheet.width } : sheet;
}

export type BadgeSideLimits = { shortMm: number; longMm: number };

export function badgeSideLimitsMm(paperSize: PaperSize): BadgeSideLimits {
  const sheet = SHEET_MM[paperSize];

  return {
    shortMm: sheet.width - 2 * SHEET_MARGIN_MM,
    longMm: sheet.height - 2 * SHEET_MARGIN_MM,
  };
}

export function isBadgeSizeValid(config: { paperSize: PaperSize; badge: BadgeSize }): boolean {
  const { widthMm, heightMm } = config.badge;
  const limits = badgeSideLimitsMm(config.paperSize);

  return (
    Number.isFinite(widthMm) &&
    Number.isFinite(heightMm) &&
    Math.min(widthMm, heightMm) >= MIN_BADGE_MM &&
    Math.min(widthMm, heightMm) <= limits.shortMm &&
    Math.max(widthMm, heightMm) <= limits.longMm
  );
}

export type SheetGrid = {
  orientation: SheetOrientation;
  sheetWidthMm: number;
  sheetHeightMm: number;
  columns: number;
  rows: number;
  perSheet: number;
  originXMm: number;
  originYMm: number;
};

function gridFor(paperSize: PaperSize, orientation: SheetOrientation, badge: BadgeSize): SheetGrid {
  const sheet = sheetDimensionsMm(paperSize, orientation);
  const columns = Math.floor((sheet.width - 2 * SHEET_MARGIN_MM) / badge.widthMm);
  const rows = Math.floor((sheet.height - 2 * SHEET_MARGIN_MM) / badge.heightMm);

  return {
    orientation,
    sheetWidthMm: sheet.width,
    sheetHeightMm: sheet.height,
    columns,
    rows,
    perSheet: columns * rows,
    originXMm: (sheet.width - columns * badge.widthMm) / 2,
    originYMm: (sheet.height - rows * badge.heightMm) / 2,
  };
}

export function sheetGrid(config: { paperSize: PaperSize; badge: BadgeSize }): SheetGrid {
  const portrait = gridFor(config.paperSize, "portrait", config.badge);
  const landscape = gridFor(config.paperSize, "landscape", config.badge);
  const best = landscape.perSheet > portrait.perSheet ? landscape : portrait;

  if (best.perSheet === 0) {
    throw new Error(
      `A ${config.badge.widthMm} × ${config.badge.heightMm} mm badge does not fit on ${config.paperSize.toUpperCase()}`,
    );
  }

  return best;
}

export function sheetSlotOriginMm(grid: SheetGrid, badge: BadgeSize, slot: number) {
  const column = slot % grid.columns;
  const row = Math.floor(slot / grid.columns);

  return {
    xMm: grid.originXMm + column * badge.widthMm,
    yMm: grid.originYMm + row * badge.heightMm,
  };
}

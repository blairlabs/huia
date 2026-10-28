// Shared badge sizing rules, imported by both the Convex mutation (server-side
// enforcement) and the client customiser (live validation) so the two can never
// drift. Keep this module free of server-only imports.

export type PaperSize = "a4" | "a3";

export type SheetOrientation = "portrait" | "landscape";

// Minimum disallows degenerate sizes; a zero/empty dimension produces a 0×0 PDF
// page that crashes the renderer.
export const MIN_BADGE_MM = 30;
export const LOGO_SIZE_MIN_MM = 3;
export const ORG_LOGO_SIZE_MAX_MM = 30;
export const SPONSOR_LOGO_SIZE_MAX_MM = 20;

// Layout spacing bounds, shared between the client customiser and the Convex
// mutation so validation never drifts.
export const MIN_CONTENT_PADDING_MM = 0;
export const MAX_CONTENT_PADDING_MM = 20;
export const MIN_ACCENT_HEIGHT_MM = 0;
export const MAX_ACCENT_HEIGHT_MM = 15;
export const MIN_LINE_GAP_MM = 0;
export const MAX_LINE_GAP_MM = 10;
export const MIN_SPONSOR_LOGO_GAP_MM = 0;
export const MAX_SPONSOR_LOGO_GAP_MM = 10;
export const MIN_LOGO_TEXT_GAP_MM = 0;
export const MAX_LOGO_TEXT_GAP_MM = 10;
export const MIN_SHEET_MARGIN_MM = 0;
export const MAX_SHEET_MARGIN_MM = 25;
export const MIN_SHEET_BADGE_GAP_MM = 0;
export const MAX_SHEET_BADGE_GAP_MM = 20;
export const MIN_CUT_GUIDE_STROKE_WIDTH_MM = 0.1;
export const MAX_CUT_GUIDE_STROKE_WIDTH_MM = 2;
export const MIN_BADGE_CORNER_RADIUS_MM = 0;
export const MAX_BADGE_CORNER_RADIUS_MM = 50;

// Sheet dimensions in millimetres.
export const SHEET_MM: Record<PaperSize, { width: number; height: number }> = {
  a4: { width: 210, height: 297 },
  a3: { width: 297, height: 420 },
};

// Default margin reserved on each edge so a badge (plus cut guides) always fits.
export const DEFAULT_SHEET_MARGIN_MM = 8;

export function sheetDimensionsMm(
  paperSize: PaperSize,
  orientation: SheetOrientation = "portrait",
): { width: number; height: number } {
  const sheet = SHEET_MM[paperSize];

  return orientation === "landscape" ? { width: sheet.height, height: sheet.width } : sheet;
}

function normalizeSheetMarginMm(sheetMarginMm = DEFAULT_SHEET_MARGIN_MM): number {
  if (!Number.isFinite(sheetMarginMm)) return DEFAULT_SHEET_MARGIN_MM;

  return Math.min(MAX_SHEET_MARGIN_MM, Math.max(MIN_SHEET_MARGIN_MM, sheetMarginMm));
}

export function maxBadgeWidthMm(
  paperSize: PaperSize,
  orientation: SheetOrientation = "portrait",
  sheetMarginMm = DEFAULT_SHEET_MARGIN_MM,
): number {
  const margin = normalizeSheetMarginMm(sheetMarginMm);

  return sheetDimensionsMm(paperSize, orientation).width - 2 * margin;
}

export function maxBadgeHeightMm(
  paperSize: PaperSize,
  orientation: SheetOrientation = "portrait",
  sheetMarginMm = DEFAULT_SHEET_MARGIN_MM,
): number {
  const margin = normalizeSheetMarginMm(sheetMarginMm);

  return sheetDimensionsMm(paperSize, orientation).height - 2 * margin;
}

export function isBadgeSizeValid(config: {
  paperSize: PaperSize;
  sheetOrientation?: SheetOrientation;
  sheetMarginMm?: number;
  badge: { widthMm: number; heightMm: number };
}): boolean {
  const orientation = config.sheetOrientation ?? "portrait";
  const margin = config.sheetMarginMm ?? DEFAULT_SHEET_MARGIN_MM;
  const { widthMm, heightMm } = config.badge;

  return (
    Number.isFinite(widthMm) &&
    Number.isFinite(heightMm) &&
    widthMm >= MIN_BADGE_MM &&
    widthMm <= maxBadgeWidthMm(config.paperSize, orientation, margin) &&
    heightMm >= MIN_BADGE_MM &&
    heightMm <= maxBadgeHeightMm(config.paperSize, orientation, margin)
  );
}

export function maxBadgeCornerRadiusMm(badgeWidthMm: number, badgeHeightMm: number): number {
  const widthBound = Number.isFinite(badgeWidthMm) ? badgeWidthMm / 2 : MAX_BADGE_CORNER_RADIUS_MM;

  const heightBound = Number.isFinite(badgeHeightMm)
    ? badgeHeightMm / 2
    : MAX_BADGE_CORNER_RADIUS_MM;

  return Math.max(0, Math.min(MAX_BADGE_CORNER_RADIUS_MM, widthBound, heightBound));
}

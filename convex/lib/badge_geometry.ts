// Shared badge sizing rules, imported by both the Convex mutation (server-side
// enforcement) and the client customiser (live validation) so the two can never
// drift. Keep this module free of server-only imports.

export type PaperSize = "a4" | "a3";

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
export const MIN_OBSTACLE_GAP_MM = 0;
export const MAX_OBSTACLE_GAP_MM = 10;
export const MIN_CUT_GUIDE_STROKE_WIDTH_MM = 0.1;
export const MAX_CUT_GUIDE_STROKE_WIDTH_MM = 2;
export const MIN_CUT_GUIDE_RADIUS_MM = 0;
export const MAX_CUT_GUIDE_RADIUS_MM = 50;

// Sheet dimensions in millimetres.
export const SHEET_MM: Record<PaperSize, { width: number; height: number }> = {
  a4: { width: 210, height: 297 },
  a3: { width: 297, height: 420 },
};

// Margin reserved on each edge so a badge (plus cut guides) always fits.
export const SHEET_MARGIN_MM = 5;

export function maxBadgeWidthMm(paperSize: PaperSize): number {
  return SHEET_MM[paperSize].width - 2 * SHEET_MARGIN_MM;
}

export function maxBadgeHeightMm(paperSize: PaperSize): number {
  return SHEET_MM[paperSize].height - 2 * SHEET_MARGIN_MM;
}

export function isBadgeSizeValid(config: {
  paperSize: PaperSize;
  badgeWidthMm: number;
  badgeHeightMm: number;
}): boolean {
  return (
    Number.isFinite(config.badgeWidthMm) &&
    Number.isFinite(config.badgeHeightMm) &&
    config.badgeWidthMm >= MIN_BADGE_MM &&
    config.badgeWidthMm <= maxBadgeWidthMm(config.paperSize) &&
    config.badgeHeightMm >= MIN_BADGE_MM &&
    config.badgeHeightMm <= maxBadgeHeightMm(config.paperSize)
  );
}

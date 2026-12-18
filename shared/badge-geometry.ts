import { z } from "zod";
import { shouldNeverHappen } from "@/shared/defects";

/** Supported print-sheet sizes, using lowercase keys for the template and dimension table. */
export const PAPER_SIZES = ["a4", "a3"] as const;

/** Accept only supported sheet sizes; orientation is chosen separately by the layout. */
export const paperSizeSchema = z.enum(PAPER_SIZES);

/** Size of the print sheet, not the size of an individual Badge. */
export type PaperSize = z.infer<typeof paperSizeSchema>;

/** Orientation of the sheet; landscape swaps the sheet axes, not the Badge axes. */
export type SheetOrientation = "portrait" | "landscape";

/** Validate numeric dimensions in millimetres; minimum size and sheet fit are checked separately. */
export const badgeDimensionsSchema = z.object({
  widthMm: z.number(),
  heightMm: z.number(),
});

/** Width and height of one Badge in millimetres, in the axes used to render it. */
export type BadgeSize = z.infer<typeof badgeDimensionsSchema>;

/** Inclusive minimum length of either Badge side, in millimetres. */
export const MIN_BADGE_MM = 30;

/** Minimum configured height for Organisation and Sponsor logos, in millimetres; fitted images can be smaller. */
export const LOGO_SIZE_MIN_MM = 3;

/** Maximum configured Organisation logo height, in millimetres. */
export const ORG_LOGO_SIZE_MAX_MM = 30;

/** Maximum configured Sponsor logo height, in millimetres. */
export const SPONSOR_LOGO_SIZE_MAX_MM = 20;

/** Minimum extra gap between lines in a text group, in millimetres; zero adds no gap. */
export const MIN_LINE_GAP_MM = 0;

/** Maximum configured extra gap between lines in a text group, in millimetres. */
export const MAX_LINE_GAP_MM = 10;

/** Minimum grid inset from each sheet edge in millimetres, excluding cut-guide stroke; centring can leave more. */
export const SHEET_MARGIN_MM = 10;

/** Printed cut-guide stroke width in millimetres, not a gap between Badges. */
export const CUT_GUIDE_STROKE_MM = 0.2;

const SPACING_SHARE_OF_SHORT_SIDE = 0.07;
const MIN_SPACING_MM = 4;
const MAX_SPACING_MM = 8;
const ACCENT_SHARE_OF_HEIGHT = 0.05;
const MIN_ACCENT_HEIGHT_MM = 4;
const MAX_ACCENT_HEIGHT_MM = 8;

/** Full portrait sheet dimensions in millimetres, before subtracting margins. */
export const SHEET_MM: Record<PaperSize, { width: number; height: number }> = {
  a4: { width: 210, height: 297 },
  a3: { width: 297, height: 420 },
};

const POINTS_PER_MM = 72 / 25.4;

/** Convert millimetres to typographic points at 72 points per inch without rounding. */
export function mmToPt(mm: number): number {
  return mm * POINTS_PER_MM;
}

function clampRounded(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Compute internal Badge padding in millimetres: 7% of the shorter side, rounded and clamped to 4–8 mm. */
export function badgeSpacingMm(badge: BadgeSize): number {
  return clampRounded(
    Math.min(badge.widthMm, badge.heightMm) * SPACING_SHARE_OF_SHORT_SIDE,
    MIN_SPACING_MM,
    MAX_SPACING_MM,
  );
}

/** Compute accent strip height when shown: 5% of Badge height, rounded and clamped to 4–8 mm. */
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

/** Maximum Badge sides in millimetres, sorted by length rather than tied to width and height. */
export type BadgeSideLimits = { shortMm: number; longMm: number };

/** Get the usable short and long sheet dimensions after subtracting the margin at both ends of each axis. */
export function badgeSideLimitsMm(paperSize: PaperSize): BadgeSideLimits {
  const sheet = SHEET_MM[paperSize];

  return {
    shortMm: sheet.width - 2 * SHEET_MARGIN_MM,
    longMm: sheet.height - 2 * SHEET_MARGIN_MM,
  };
}

/** For a supported paper size, check finite Badge dimensions, minimum sides, and fit in at least one orientation. */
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

/** Centred layout with sheet dimensions and grid origin in millimetres, plus counts of contiguous Badge slots. */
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

/**
 * Centre a gapless grid in the sheet orientation that fits the most unrotated Badges,
 * choosing portrait on ties. Parse untrusted input and call `isBadgeSizeValid` first: this
 * calculation assumes positive finite dimensions.
 *
 * @throws {Error} If the prevalidated dimensions fit no Badges on the sheet.
 */
export function sheetGrid(config: { paperSize: PaperSize; badge: BadgeSize }): SheetGrid {
  const portrait = gridFor(config.paperSize, "portrait", config.badge);
  const landscape = gridFor(config.paperSize, "landscape", config.badge);
  const best = landscape.perSheet > portrait.perSheet ? landscape : portrait;

  if (best.perSheet === 0) {
    shouldNeverHappen(
      `A ${config.badge.widthMm} × ${config.badge.heightMm} mm badge does not fit on ${config.paperSize.toUpperCase()}`,
    );
  }

  return best;
}

/** Return a slot's top-left sheet coordinates in millimetres from an unchecked zero-based, row-major index. */
export function sheetSlotOriginMm(grid: SheetGrid, badge: BadgeSize, slot: number) {
  const column = slot % grid.columns;
  const row = Math.floor(slot / grid.columns);

  return {
    xMm: grid.originXMm + column * badge.widthMm,
    yMm: grid.originYMm + row * badge.heightMm,
  };
}

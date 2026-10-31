import {
  LOGO_SIZE_MIN_MM,
  MIN_BADGE_MM,
  type PaperSize,
  type SheetOrientation,
} from "@/shared/badge-geometry";

import type { PrintableKind } from "@/shared/printable-kinds";
import {
  DEFAULT_BADGE_CONFIG as SHARED_DEFAULT_BADGE_CONFIG,
  defaultConfigForKind as sharedDefaultConfigForKind,
} from "@/shared/printable-defaults";

export { defaultFlagHeightMm } from "@/shared/printable-defaults";

export type { PaperSize, PrintableKind, SheetOrientation };

export type BadgeLinePosition = "top" | "middle" | "bottom";

export type BadgeLineFontWeight = 400 | 500 | 600 | 700;

export type BadgeAccentColorSource = "organization" | "custom";

export type BadgeHorizontalAlignment = "left" | "center" | "right";

export function isBadgeLinePosition(value: string | null): value is BadgeLinePosition {
  return value === "top" || value === "middle" || value === "bottom";
}

export function isBadgeAccentColorSource(value: string | null): value is BadgeAccentColorSource {
  return value === "organization" || value === "custom";
}

export function isBadgeHorizontalAlignment(
  value: string | null,
): value is BadgeHorizontalAlignment {
  return value === "left" || value === "center" || value === "right";
}

export type BadgeDimensions = {
  widthMm: number;
  heightMm: number;
  cornerRadiusMm: number;
  contentPaddingMm: number;
};

export type CutGuidesConfig = {
  enabled: boolean;
  color: string;
  strokeWidthMm: number;
};

type BadgeLinePlacement = {
  id: string;
  position: BadgeLinePosition;
  horizontalAlignment: BadgeHorizontalAlignment;
  order: number;
};

export type BadgeTextLine = BadgeLinePlacement & {
  kind: "text";
  template: string;
  fontFamily: string;
  fontSizePt: number;
  fontWeight: BadgeLineFontWeight;
  textColor: string;
};

export type BadgeCountryFlagLine = BadgeLinePlacement & {
  kind: "countryFlag";
  fieldKey: string;
  heightMm: number;
};

export type BadgeLine = BadgeTextLine | BadgeCountryFlagLine;

export type BadgeConfig = {
  kind: PrintableKind;
  paperSize: PaperSize;
  sheetOrientation: SheetOrientation;
  sheetMarginMm: number;
  sheetBadgeGapXMm: number;
  sheetBadgeGapYMm: number;
  badge: BadgeDimensions;
  orgLogoHeightMm: number;
  orgLogoAlignment: BadgeHorizontalAlignment;
  sponsorLogoHeightMm: number;
  sponsorLogoAlignment: BadgeHorizontalAlignment;
  showSponsorLogos: boolean;
  cutGuides: CutGuidesConfig;
  showLogo: boolean;
  accentEnabled: boolean;
  accentColorSource: BadgeAccentColorSource;
  accentColorOverride?: string;
  accentHeightMm: number;
  lineGapMm: number;
  sponsorLogoGapMm: number;
  orgLogoTextGapMm: number;
  sponsorLogoTextGapMm: number;
  lines: BadgeLine[];
};

export type BadgeBranding = {
  assetOrigin?: string;
  accentColor?: string;
  logoUrl?: string | null;
  sponsorLogoUrls: string[];
};

export type BadgeParticipant = {
  id: string;
  name: string;
  email?: string | null;
  answersByKey: Record<string, string>;
  flagCodesByKey: Record<string, string>;
};

export const PAPER_SIZES: Record<PaperSize, { widthPt: number; heightPt: number }> = {
  a4: { widthPt: 595.28, heightPt: 841.89 },
  a3: { widthPt: 841.89, heightPt: 1190.55 },
};

export const DEFAULT_BADGE_CONFIG: BadgeConfig = SHARED_DEFAULT_BADGE_CONFIG;

export function defaultConfigForKind(kind: PrintableKind): BadgeConfig {
  return sharedDefaultConfigForKind(kind);
}

export const BADGE_MIN_MM = MIN_BADGE_MM;

export {
  LOGO_SIZE_MIN_MM,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
  MIN_CONTENT_PADDING_MM,
  MAX_CONTENT_PADDING_MM,
  MIN_ACCENT_HEIGHT_MM,
  MAX_ACCENT_HEIGHT_MM,
  MIN_LINE_GAP_MM,
  MAX_LINE_GAP_MM,
  MIN_SPONSOR_LOGO_GAP_MM,
  MAX_SPONSOR_LOGO_GAP_MM,
  MIN_LOGO_TEXT_GAP_MM,
  MAX_LOGO_TEXT_GAP_MM,
  MIN_SHEET_MARGIN_MM,
  MAX_SHEET_MARGIN_MM,
  MIN_SHEET_BADGE_GAP_MM,
  MAX_SHEET_BADGE_GAP_MM,
  MIN_CUT_GUIDE_STROKE_WIDTH_MM,
  MAX_CUT_GUIDE_STROKE_WIDTH_MM,
  MIN_BADGE_CORNER_RADIUS_MM,
  maxBadgeWidthMm,
  maxBadgeHeightMm,
  maxBadgeCornerRadiusMm,
  isBadgeSizeValid,
} from "@/shared/badge-geometry";

export function mmToPt(mm: number): number {
  return mm * 2.834645669;
}

export function clampLogoSizeMm(value: number, max: number): number {
  if (!Number.isFinite(value)) return LOGO_SIZE_MIN_MM;

  return Math.min(max, Math.max(LOGO_SIZE_MIN_MM, value));
}

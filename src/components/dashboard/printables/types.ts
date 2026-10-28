import {
  LOGO_SIZE_MIN_MM,
  MIN_BADGE_MM,
  DEFAULT_SHEET_MARGIN_MM,
  type PaperSize,
  type SheetOrientation,
} from "@/convex/lib/badge_geometry";

export type { PaperSize, SheetOrientation };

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

export type BadgeLine = {
  id: string;
  template: string;
  position: BadgeLinePosition;
  horizontalAlignment: BadgeHorizontalAlignment;
  fontFamily: string;
  fontSizePt: number;
  fontWeight: BadgeLineFontWeight;
  textColor: string;
  order: number;
};

export type BadgeConfig = {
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
  accentColor?: string;
  logoUrl?: string | null;
  sponsorLogoUrls: string[];
};

export type BadgeParticipant = {
  id: string;
  name: string;
  email?: string | null;
  answersByKey: Record<string, string>;
};

// Page dimensions in PostScript points (1pt = 1/72 inch), matching @react-pdf's
// "A4"/"A3" presets so tiling maths and the rendered page agree exactly.
export const PAPER_SIZES: Record<PaperSize, { widthPt: number; heightPt: number }> = {
  a4: { widthPt: 595.28, heightPt: 841.89 },
  a3: { widthPt: 841.89, heightPt: 1190.55 },
};

export const DEFAULT_BADGE_CONFIG: BadgeConfig = {
  paperSize: "a3",
  sheetOrientation: "landscape",
  sheetMarginMm: DEFAULT_SHEET_MARGIN_MM,
  sheetBadgeGapXMm: 4,
  sheetBadgeGapYMm: 4,
  badge: {
    widthMm: 110,
    heightMm: 150,
    cornerRadiusMm: 8,
    contentPaddingMm: 8,
  },
  orgLogoHeightMm: 12,
  orgLogoAlignment: "center",
  sponsorLogoHeightMm: 12,
  sponsorLogoAlignment: "left",
  showSponsorLogos: false,
  cutGuides: {
    enabled: true,
    color: "#cccccc",
    strokeWidthMm: 0.4,
  },
  showLogo: true,
  accentEnabled: true,
  accentColorSource: "organization",
  accentHeightMm: 8,
  lineGapMm: 1.5,
  sponsorLogoGapMm: 4,
  orgLogoTextGapMm: 4,
  sponsorLogoTextGapMm: 4,
  lines: [
    {
      id: "name",
      template: "{{ name }}",
      position: "middle",
      horizontalAlignment: "center",
      fontFamily: "IBM Plex Sans",
      fontSizePt: 28,
      fontWeight: 600,
      textColor: "#000000",
      order: 0,
    },
    {
      id: "email",
      template: "{{ email }}",
      position: "middle",
      horizontalAlignment: "center",
      fontFamily: "IBM Plex Sans",
      fontSizePt: 24,
      fontWeight: 400,
      textColor: "#333333",
      order: 1,
    },
    {
      id: "year",
      template: "Event 2026",
      position: "bottom",
      horizontalAlignment: "center",
      fontFamily: "IBM Plex Sans",
      fontSizePt: 14,
      fontWeight: 400,
      textColor: "#000000",
      order: 2,
    },
  ],
};

export const BADGE_MIN_MM = MIN_BADGE_MM;

// Badge sizing bounds and validation live in the shared geometry module so the
// client and the Convex mutation enforce identical rules.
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
} from "@/convex/lib/badge_geometry";

export function mmToPt(mm: number): number {
  return mm * 2.834645669;
}

export function clampLogoSizeMm(value: number, max: number): number {
  if (!Number.isFinite(value)) return LOGO_SIZE_MIN_MM;

  return Math.min(max, Math.max(LOGO_SIZE_MIN_MM, value));
}

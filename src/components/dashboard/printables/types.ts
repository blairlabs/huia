import { LOGO_SIZE_MIN_MM, MIN_BADGE_MM, type PaperSize } from "@/convex/lib/badge_geometry";

export type { PaperSize };
export type BadgeLinePosition = "top" | "middle" | "bottom";
export type BadgeLineFontWeight = 400 | 500 | 600 | 700;
export type BadgeAccentMode = "organization" | "custom" | "none";

export type BadgeLine = {
  id: string;
  template: string;
  position: BadgeLinePosition;
  fontSizeMm: number;
  fontWeight: BadgeLineFontWeight;
  textColor: string;
  order: number;
};

export type BadgeConfig = {
  paperSize: PaperSize;
  badgeWidthMm: number;
  badgeHeightMm: number;
  orgLogoHeightMm: number;
  sponsorLogoHeightMm: number;
  cutGuides: boolean;
  cutGuideColor: string;
  cutGuideStrokeWidthMm: number;
  cutGuideRadiusMm: number;
  showLogo: boolean;
  accentMode: BadgeAccentMode;
  accentColorOverride?: string;
  fontFamily: string;
  contentPaddingMm: number;
  accentHeightMm: number;
  lineGapMm: number;
  sponsorLogoGapMm: number;
  obstacleGapMm: number;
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
  paperSize: "a4",
  badgeWidthMm: 90,
  badgeHeightMm: 54,
  orgLogoHeightMm: 9,
  sponsorLogoHeightMm: 5,
  cutGuides: true,
  cutGuideColor: "#d4d4d8",
  cutGuideStrokeWidthMm: 0.2,
  cutGuideRadiusMm: 0,
  showLogo: true,
  accentMode: "organization",
  fontFamily: "IBM Plex Sans",
  contentPaddingMm: 3.5,
  accentHeightMm: 2,
  lineGapMm: 0.7,
  sponsorLogoGapMm: 2,
  obstacleGapMm: 2.8,
  lines: [
    {
      id: "name",
      template: "{{ name }}",
      position: "middle",
      fontSizeMm: 8.5,
      fontWeight: 600,
      textColor: "#18181b",
      order: 0,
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
  MIN_OBSTACLE_GAP_MM,
  MAX_OBSTACLE_GAP_MM,
  MIN_CUT_GUIDE_STROKE_WIDTH_MM,
  MAX_CUT_GUIDE_STROKE_WIDTH_MM,
  MIN_CUT_GUIDE_RADIUS_MM,
  MAX_CUT_GUIDE_RADIUS_MM,
  maxBadgeWidthMm,
  maxBadgeHeightMm,
  isBadgeSizeValid,
} from "@/convex/lib/badge_geometry";

export function mmToPt(mm: number): number {
  return mm * 2.834645669;
}

export function clampLogoSizeMm(value: number, max: number): number {
  if (!Number.isFinite(value)) return LOGO_SIZE_MIN_MM;
  return Math.min(max, Math.max(LOGO_SIZE_MIN_MM, value));
}

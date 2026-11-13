import { LOGO_SIZE_MIN_MM, MIN_BADGE_MM } from "@/shared/badge-geometry";
import {
  DEFAULT_BADGE_FONT_FAMILY,
  type BadgeAccentColorSource,
  type BadgeConfig,
  type BadgeLinePosition,
} from "@/shared/badge-config";

export type {
  BadgeAccentColorSource,
  BadgeConfig,
  BadgeDimensions,
  BadgeLine,
  BadgeLineFontWeight,
  BadgeLinePosition,
} from "@/shared/badge-config";

export function isBadgeLinePosition(value: string | null): value is BadgeLinePosition {
  return value === "top" || value === "middle" || value === "bottom";
}

export function isBadgeAccentColorSource(value: string | null): value is BadgeAccentColorSource {
  return value === "organization" || value === "custom";
}

export type BadgeImage = {
  src: string;
  widthPx: number;
  heightPx: number;
};

export type BadgeBranding = {
  accentColor?: string;
  logo: BadgeImage | null;
  sponsorLogos: BadgeImage[];
};

export type BadgeParticipant = {
  id: string;
  name: string;
  email?: string | null;
  answersByKey: Record<string, string>;
};

export const DEFAULT_BADGE_CONFIG: BadgeConfig = {
  paperSize: "a3",
  sheetOrientation: "landscape",
  badge: {
    widthMm: 110,
    heightMm: 150,
    cornerRadiusMm: 8,
  },
  orgLogoHeightMm: 12,
  sponsorLogoHeightMm: 12,
  showSponsorLogos: false,
  showLogo: true,
  accentEnabled: true,
  accentColorSource: "organization",
  lineGapMm: 1.5,
  lines: [
    {
      id: "name",
      template: "{{ name }}",
      position: "middle",
      fontFamily: DEFAULT_BADGE_FONT_FAMILY,
      fontSizePt: 28,
      fontWeight: 600,
      textColor: "#000000",
      order: 0,
    },
    {
      id: "email",
      template: "{{ email }}",
      position: "middle",
      fontFamily: DEFAULT_BADGE_FONT_FAMILY,
      fontSizePt: 24,
      fontWeight: 400,
      textColor: "#333333",
      order: 1,
    },
    {
      id: "year",
      template: "Event 2026",
      position: "bottom",
      fontFamily: DEFAULT_BADGE_FONT_FAMILY,
      fontSizePt: 14,
      fontWeight: 400,
      textColor: "#000000",
      order: 2,
    },
  ],
};

export const BADGE_MIN_MM = MIN_BADGE_MM;

export {
  LOGO_SIZE_MIN_MM,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
  MIN_LINE_GAP_MM,
  MAX_LINE_GAP_MM,
  MIN_BADGE_CORNER_RADIUS_MM,
  maxBadgeWidthMm,
  maxBadgeHeightMm,
  maxBadgeCornerRadiusMm,
  isBadgeSizeValid,
  mmToPt,
} from "@/shared/badge-geometry";

export function clampLogoSizeMm(value: number, max: number): number {
  if (!Number.isFinite(value)) return LOGO_SIZE_MIN_MM;

  return Math.min(max, Math.max(LOGO_SIZE_MIN_MM, value));
}

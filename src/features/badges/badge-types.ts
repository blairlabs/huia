import { LOGO_SIZE_MIN_MM, MIN_BADGE_MM } from "@/shared/badge-geometry";
import {
  BADGE_ACCENT_COLOR_SOURCES,
  BADGE_LINE_POSITIONS,
  DEFAULT_BADGE_FONT_FAMILY,
} from "@/shared/badge-config";
import type { BadgeAccentColorSource, BadgeConfig, BadgeLinePosition } from "@/shared/badge-config";

export type {
  BadgeConfig,
  BadgeLine,
  BadgeLineFontWeight,
  BadgeLinePosition,
} from "@/shared/badge-config";

export type { BadgeSize } from "@/shared/badge-geometry";

/**
 * Narrows a value to a supported badge line vertical position.
 */
export function isBadgeLinePosition(value: string | null): value is BadgeLinePosition {
  return BADGE_LINE_POSITIONS.some((position) => position === value);
}

/**
 * Narrows a value to a supported badge accent colour source.
 */
export function isBadgeAccentColorSource(value: string | null): value is BadgeAccentColorSource {
  return BADGE_ACCENT_COLOR_SOURCES.some((source) => source === value);
}

/**
 * Rasterized image as a data URL with its intrinsic pixel dimensions.
 */
export type BadgeImage = {
  src: string;
  widthPx: number;
  heightPx: number;
};

/**
 * Resolved images and optional accent colour used when rendering badges.
 */
export type BadgeBranding = {
  accentColor?: string;
  logo: BadgeImage | null;
  sponsorLogos: BadgeImage[];
};

/**
 * Participant values available to badge template lines and Participant Field answers keyed by field key.
 */
export type BadgeParticipant = {
  id: string;
  name: string;
  email?: string | null;
  answersByKey: Record<string, string>;
};

/**
 * Default Badge Template config used when no template is saved.
 */
export const DEFAULT_BADGE_CONFIG: BadgeConfig = {
  paperSize: "a3",
  badge: {
    widthMm: 110,
    heightMm: 150,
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

/**
 * Minimum badge side length in millimetres.
 */
export const BADGE_MIN_MM = MIN_BADGE_MM;

export {
  LOGO_SIZE_MIN_MM,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
  MIN_LINE_GAP_MM,
  MAX_LINE_GAP_MM,
  badgeSideLimitsMm,
  isBadgeSizeValid,
  mmToPt,
} from "@/shared/badge-geometry";

/**
 * Clamps a logo height in millimetres between the shared logo minimum and the supplied maximum, falling back to the minimum for non-finite input.
 */
export function clampLogoSizeMm(value: number, max: number): number {
  if (!Number.isFinite(value)) return LOGO_SIZE_MIN_MM;

  return Math.min(max, Math.max(LOGO_SIZE_MIN_MM, value));
}

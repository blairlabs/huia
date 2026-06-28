import type { PaperSize } from "@/convex/lib/badge_geometry";

export type { PaperSize };
export type BadgeLinePosition = "top" | "middle" | "bottom";
export type BadgeLineSize = "xs" | "sm" | "md" | "lg" | "xl";
export type BadgeAccentMode = "organization" | "custom" | "none";

export type BadgeLine = {
  id: string;
  template: string;
  position: BadgeLinePosition;
  size: BadgeLineSize;
  order: number;
};

export type BadgeConfig = {
  paperSize: PaperSize;
  badgeWidthMm: number;
  badgeHeightMm: number;
  cutGuides: boolean;
  showLogo: boolean;
  accentMode: BadgeAccentMode;
  accentColorOverride?: string;
  fontFamily: string;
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
  cutGuides: true,
  showLogo: true,
  accentMode: "organization",
  fontFamily: "IBM Plex Sans",
  lines: [
    {
      id: "name",
      template: "{{ name }}",
      position: "middle",
      size: "xl",
      order: 0,
    },
  ],
};

export const BADGE_SIZE_PRESETS: { label: string; widthMm: number; heightMm: number }[] = [
  { label: "Name badge", widthMm: 90, heightMm: 54 },
  { label: "Lanyard insert", widthMm: 100, heightMm: 70 },
  { label: "Large", widthMm: 105, heightMm: 74 },
];

// Badge sizing bounds and validation live in the shared geometry module so the
// client and the Convex mutation enforce identical rules.
export {
  MIN_BADGE_MM as BADGE_MIN_MM,
  maxBadgeWidthMm,
  maxBadgeHeightMm,
  isBadgeSizeValid,
} from "@/convex/lib/badge_geometry";

export function mmToPt(mm: number): number {
  return mm * 2.834645669;
}

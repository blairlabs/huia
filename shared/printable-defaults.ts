import type { BadgeConfigInput } from "./badge-config";
import { DEFAULT_SHEET_MARGIN_MM } from "./badge-geometry";
import {
  applyPrintableKindPreset,
  PRINTABLE_KIND_PRESETS,
  type PresetPrintableKind,
  type PrintableKind,
} from "./printable-kinds";

export const DEFAULT_BADGE_CONFIG: BadgeConfigInput = {
  kind: "badge",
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
      kind: "text",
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
      kind: "text",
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
      kind: "text",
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

function presetDefaultConfig(kind: PresetPrintableKind): BadgeConfigInput {
  const large = kind !== "tentA5";

  return applyPrintableKindPreset({
    ...DEFAULT_BADGE_CONFIG,
    kind,
    badge: { ...DEFAULT_BADGE_CONFIG.badge, contentPaddingMm: large ? 15 : 12 },
    orgLogoHeightMm: large ? 18 : 12,
    accentHeightMm: large ? 10 : 8,
    cutGuides: { ...DEFAULT_BADGE_CONFIG.cutGuides, enabled: PRINTABLE_KIND_PRESETS[kind].folded },
    lines: [
      {
        kind: "text",
        id: "name",
        template: "{{ name }}",
        position: "middle",
        horizontalAlignment: "center",
        fontFamily: "IBM Plex Sans",
        fontSizePt: large ? 72 : 48,
        fontWeight: 700,
        textColor: "#000000",
        order: 0,
      },
    ],
  });
}

export function defaultConfigForKind(kind: PrintableKind): BadgeConfigInput {
  return kind === "badge" ? DEFAULT_BADGE_CONFIG : presetDefaultConfig(kind);
}

export function defaultFlagHeightMm(kind: PrintableKind): number {
  if (kind === "badge") return 20;

  return kind === "tentA5" ? 40 : 60;
}

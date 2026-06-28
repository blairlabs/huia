/** Top-level printable template fields that round-trip through the customiser form. */
export const BADGE_TEMPLATE_CONFIG_KEYS = [
  "paperSize",
  "sheetOrientation",
  "sheetMarginMm",
  "sheetBadgeGapXMm",
  "sheetBadgeGapYMm",
  "badge",
  "cutGuides",
  "orgLogoHeightMm",
  "orgLogoAlignment",
  "sponsorLogoHeightMm",
  "sponsorLogoAlignment",
  "showLogo",
  "showSponsorLogos",
  "accentEnabled",
  "accentColorSource",
  "accentColorOverride",
  "accentHeightMm",
  "lineGapMm",
  "sponsorLogoGapMm",
  "orgLogoTextGapMm",
  "sponsorLogoTextGapMm",
  "lines",
] as const;

export type BadgeTemplateConfigKey = (typeof BADGE_TEMPLATE_CONFIG_KEYS)[number];

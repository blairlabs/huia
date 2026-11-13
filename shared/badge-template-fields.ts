export const BADGE_TEMPLATE_CONFIG_KEYS = [
  "paperSize",
  "sheetOrientation",
  "badge",
  "orgLogoHeightMm",
  "sponsorLogoHeightMm",
  "showLogo",
  "showSponsorLogos",
  "accentEnabled",
  "accentColorSource",
  "accentColorOverride",
  "lineGapMm",
  "lines",
] as const;

export type BadgeTemplateConfigKey = (typeof BADGE_TEMPLATE_CONFIG_KEYS)[number];

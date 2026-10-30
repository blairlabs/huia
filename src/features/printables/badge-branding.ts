import { DEFAULT_LINE_TEXT_COLOR } from "@/features/printables/badge-layout";
import type { RasterizedLogos } from "@/features/printables/use-rasterized-logos";
import type { BadgeBranding, BadgeConfig } from "@/features/printables/printable-types";

export function badgeBrandingFor(
  config: BadgeConfig,
  orgAccentColor: string | null | undefined,
  logos: RasterizedLogos,
): BadgeBranding {
  return {
    accentColor: !config.accentEnabled
      ? undefined
      : config.accentColorSource === "custom"
        ? (config.accentColorOverride ?? orgAccentColor ?? DEFAULT_LINE_TEXT_COLOR)
        : (orgAccentColor ?? DEFAULT_LINE_TEXT_COLOR),
    logoUrl: logos.orgLogoUrl,
    sponsorLogoUrls: config.showSponsorLogos ? logos.sponsorLogoUrls : [],
  };
}

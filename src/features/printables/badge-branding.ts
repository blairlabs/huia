import { DEFAULT_LINE_TEXT_COLOR } from "@/features/printables/badge-layout";
import type { RasterizedLogos } from "@/features/printables/use-rasterized-logos";
import type { BadgeBranding, BadgeConfig } from "@/features/printables/printable-types";

export function badgeBrandingFor(
  config: BadgeConfig,
  orgAccentColor: string | null | undefined,
  logos: RasterizedLogos,
): BadgeBranding {
  return {
    accentColor: config.accentEnabled
      ? ((config.accentColorSource === "custom" ? config.accentColorOverride : undefined) ??
        orgAccentColor ??
        DEFAULT_LINE_TEXT_COLOR)
      : undefined,
    logo: logos.orgLogo,
    sponsorLogos: config.showSponsorLogos ? logos.sponsorLogos : [],
  };
}

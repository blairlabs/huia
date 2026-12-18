import { DEFAULT_LINE_TEXT_COLOR } from "@/features/badges/badge-layout";
import type { RasterizedLogos } from "@/features/badges/use-rasterized-logos";
import type { BadgeBranding, BadgeConfig } from "@/features/badges/badge-types";

/**
 * Resolve badge branding for a config: the accent colour is present only when
 * accent is enabled, using `accentColorOverride` when `accentColorSource` is
 * `"custom"`, then falling back to the organisation accent and the default
 * line colour; sponsor logos appear only when enabled.
 */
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

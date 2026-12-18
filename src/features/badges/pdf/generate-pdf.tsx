import type { BadgeBranding, BadgeConfig, BadgeParticipant } from "@/features/badges/badge-types";
import { badgeTextRequests } from "@/features/badges/badge-layout";
import { loadBadgeTextMeasurer } from "@/features/badges/badge-text-metrics";

/**
 * Renders the supplied participants onto badge sheets using the given branding and config, returning the generated PDF as a Blob.
 */
export async function generateBadgePdfBlob(props: {
  participants: (BadgeParticipant | undefined)[];
  branding: BadgeBranding;
  config: BadgeConfig;
}): Promise<Blob> {
  const [{ pdf }, { BadgeSheetDocument }, measure] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/features/badges/pdf/badge-document"),
    loadBadgeTextMeasurer(badgeTextRequests(props.config, props.participants)),
  ]);

  return await pdf(<BadgeSheetDocument {...props} measure={measure} />).toBlob();
}

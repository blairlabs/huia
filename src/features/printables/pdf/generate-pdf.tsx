import type {
  BadgeBranding,
  BadgeConfig,
  BadgeParticipant,
} from "@/features/printables/printable-types";
import { badgeTextRequests } from "@/features/printables/badge-layout";
import { loadBadgeTextMeasurer } from "@/features/printables/badge-text-metrics";

export async function generateBadgePdfBlob(props: {
  participants: (BadgeParticipant | undefined)[];
  branding: BadgeBranding;
  config: BadgeConfig;
}): Promise<Blob> {
  const [{ pdf }, { BadgeSheetDocument }, measure] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/features/printables/pdf/badge-document"),
    loadBadgeTextMeasurer(badgeTextRequests(props.config, props.participants)),
  ]);

  return await pdf(<BadgeSheetDocument {...props} measure={measure} />).toBlob();
}

import type {
  BadgeBranding,
  BadgeConfig,
  BadgeParticipant,
} from "@/components/dashboard/printables/types";

export async function generateBadgePdfBlob(props: {
  participants: BadgeParticipant[];
  branding: BadgeBranding;
  config: BadgeConfig;
}): Promise<Blob> {
  const [{ pdf }, { BadgeSheetDocument }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/components/dashboard/printables/badge-document"),
  ]);

  return pdf(<BadgeSheetDocument {...props} />).toBlob();
}

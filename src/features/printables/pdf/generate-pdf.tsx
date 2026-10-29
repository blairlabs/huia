import type {
  BadgeBranding,
  BadgeConfig,
  BadgeParticipant,
} from "@/features/printables/printable-types";

export async function generateBadgePdfBlob(props: {
  participants: BadgeParticipant[];
  branding: BadgeBranding;
  config: BadgeConfig;
}): Promise<Blob> {
  const [{ pdf }, { BadgeSheetDocument }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/features/printables/pdf/badge-document"),
  ]);

  return pdf(<BadgeSheetDocument {...props} />).toBlob();
}

import type {
  BadgeBranding,
  BadgeConfig,
  BadgeParticipant,
} from "@/features/printables/printable-types";
import type { CheckInListEntry } from "@/features/printables/check-in-list";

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

export async function generateCheckInListPdfBlob(props: {
  eventName: string;
  variantLabel: string;
  generatedAtLabel: string;
  fields: readonly { id: string; label: string }[];
  entries: readonly CheckInListEntry[];
}): Promise<Blob> {
  const [{ pdf }, { CheckInListDocument }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/features/printables/pdf/check-in-list-document"),
  ]);

  return pdf(<CheckInListDocument {...props} />).toBlob();
}

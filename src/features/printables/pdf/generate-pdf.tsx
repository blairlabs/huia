import type {
  BadgeBranding,
  BadgeConfig,
  BadgeParticipant,
} from "@/features/printables/printable-types";
import type { ComponentProps } from "react";
import type { CheckInListDocument } from "@/features/printables/pdf/check-in-list-document";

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

export async function generateCheckInListPdfBlob(
  props: ComponentProps<typeof CheckInListDocument>,
): Promise<Blob> {
  const [{ pdf }, { CheckInListDocument }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/features/printables/pdf/check-in-list-document"),
  ]);

  return pdf(<CheckInListDocument {...props} />).toBlob();
}

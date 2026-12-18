import { sortDoorListParticipants } from "@/shared/door-list";
import type { DoorListPdfDocumentProps } from "@/features/door-list/pdf/door-list-document";
import { registerBadgeFonts } from "@/features/badges/pdf/badge-fonts";

/** Generate a door-list PDF Blob, sorting Participants for the paper list and registering badge fonts before rendering. */
export async function generateDoorListPdfBlob(props: DoorListPdfDocumentProps): Promise<Blob> {
  const [{ pdf }, { DoorListPdfDocument }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/features/door-list/pdf/door-list-document"),
  ]);

  registerBadgeFonts();

  return await pdf(
    <DoorListPdfDocument {...props} participants={sortDoorListParticipants(props.participants)} />,
  ).toBlob();
}

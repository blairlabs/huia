import { Result } from "effect";
import { sortDoorListParticipants } from "@/shared/door-list";
import type { DoorListPdfDocumentProps } from "@/features/door-list/pdf/door-list-document";
import { runPdf } from "@/lib/pdf-renderer";
import type { PdfRendererError } from "@/lib/pdf-renderer";

/**
 * Generate a door-list PDF Blob, sorting Participants for the paper list and registering badge fonts after the renderer loads.
 *
 * @returns The generated PDF Blob, or fails with `PdfRendererError`.
 * @throws Rejects when the badge fonts module cannot be loaded or registered, which is a defect.
 */
export async function generateDoorListPdfBlob(
  props: DoorListPdfDocumentProps,
): Promise<Result.Result<Blob, PdfRendererError>> {
  const renderer = await runPdf(
    "loadRenderer",
    "RendererUnavailable",
    () => import("@react-pdf/renderer"),
  );

  if (Result.isFailure(renderer)) return Result.fail(renderer.failure);

  const documentModule = await runPdf(
    "loadDoorListDoc",
    "DocumentUnavailable",
    () => import("@/features/door-list/pdf/door-list-document"),
  );

  if (Result.isFailure(documentModule)) return Result.fail(documentModule.failure);
  const { registerBadgeFonts } = await import("@/features/badges/pdf/badge-fonts");
  registerBadgeFonts();
  const { DoorListPdfDocument } = documentModule.success;

  const document = (
    <DoorListPdfDocument {...props} participants={sortDoorListParticipants(props.participants)} />
  );

  return await runPdf("renderPdf", "RenderFailed", () => renderer.success.pdf(document).toBlob());
}

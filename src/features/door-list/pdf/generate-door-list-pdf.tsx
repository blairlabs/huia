import { Result } from "effect";
import { sortDoorListParticipants } from "@/shared/door-list";
import type { DoorListPdfDocumentProps } from "@/features/door-list/pdf/door-list-document";
import { registerBadgeFonts } from "@/features/badges/pdf/badge-fonts";
import { runPdf, type PdfRendererError } from "@/lib/pdf-renderer";

/**
 * Generate a door-list PDF Blob, sorting Participants for the paper list and registering badge fonts before rendering.
 *
 * @returns The generated PDF Blob, or fails with `PdfRendererError`.
 */
export async function generateDoorListPdfBlob(
  props: DoorListPdfDocumentProps,
): Promise<Result.Result<Blob, PdfRendererError>> {
  const loaded = Result.all(
    await Promise.all([
      runPdf("loadRenderer", "RendererUnavailable", () => import("@react-pdf/renderer")),
      runPdf(
        "loadDoorListDoc",
        "DocumentUnavailable",
        () => import("@/features/door-list/pdf/door-list-document"),
      ),
    ]),
  );

  if (Result.isFailure(loaded)) return Result.fail(loaded.failure);
  const [renderer, documentModule] = loaded.success;
  registerBadgeFonts();
  const { DoorListPdfDocument } = documentModule;

  const document = (
    <DoorListPdfDocument {...props} participants={sortDoorListParticipants(props.participants)} />
  );

  return await runPdf("renderPdf", "RenderFailed", () => renderer.pdf(document).toBlob());
}

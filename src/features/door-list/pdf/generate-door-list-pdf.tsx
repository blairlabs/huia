import { Effect } from "effect";
import { sortDoorListParticipants } from "@/shared/door-list";
import type { DoorListPdfDocumentProps } from "@/features/door-list/pdf/door-list-document";
import { runPdf } from "@/lib/pdf-renderer";
import type { PdfRendererError } from "@/lib/pdf-renderer";

/**
 * Generate a door-list PDF Blob, sorting Participants for the paper list and registering badge fonts after the renderer loads.
 *
 * @returns The generated PDF Blob, or fails with `PdfRendererError`. A badge fonts module that cannot be loaded or registered is a defect.
 */
export function generateDoorListPdfBlob(
  props: DoorListPdfDocumentProps,
): Effect.Effect<Blob, PdfRendererError> {
  return Effect.gen(function* () {
    const renderer = yield* runPdf(
      "loadRenderer",
      "RendererUnavailable",
      () => import("@react-pdf/renderer"),
    );

    const { DoorListPdfDocument } = yield* runPdf(
      "loadDoorListDoc",
      "DocumentUnavailable",
      () => import("@/features/door-list/pdf/door-list-document"),
    );

    const { registerBadgeFonts } = yield* Effect.promise(
      () => import("@/features/badges/pdf/badge-fonts"),
    );

    registerBadgeFonts();

    const document = (
      <DoorListPdfDocument {...props} participants={sortDoorListParticipants(props.participants)} />
    );

    return yield* runPdf("renderPdf", "RenderFailed", () => renderer.pdf(document).toBlob());
  });
}

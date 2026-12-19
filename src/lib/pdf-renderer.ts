import { Data, Result } from "effect";

/** Expected failure at the PDF renderer boundary. */
export class PdfRendererError extends Data.TaggedError("PdfRendererError")<{
  readonly operation: "loadRenderer" | "loadBadgeDoc" | "loadDoorListDoc" | "renderPdf";
  readonly reason: "RendererUnavailable" | "DocumentUnavailable" | "RenderFailed";
  readonly cause: unknown;
}> {}

/**
 * Runs a lazy PDF load or render step, translating rejections into `PdfRendererError`.
 * @returns The loaded or rendered value, or fails with `PdfRendererError` when the step rejects.
 */
export async function runPdf<A>(
  operation: PdfRendererError["operation"],
  reason: PdfRendererError["reason"],
  work: () => Promise<A>,
): Promise<Result.Result<A, PdfRendererError>> {
  try {
    return Result.succeed(await work());
  } catch (cause) {
    return Result.fail(new PdfRendererError({ operation, reason, cause }));
  }
}

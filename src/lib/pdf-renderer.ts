import { Data, Effect } from "effect";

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
export function runPdf<A>(
  operation: PdfRendererError["operation"],
  reason: PdfRendererError["reason"],
  work: () => Promise<A>,
): Effect.Effect<A, PdfRendererError> {
  return Effect.tryPromise({
    try: work,
    catch: (cause) => new PdfRendererError({ operation, reason, cause }),
  });
}

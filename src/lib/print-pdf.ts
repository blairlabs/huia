import { Data, Effect } from "effect";

const PDF_LOAD_TIMEOUT = "30 seconds";

/** Expected failure when the browser does not load a PDF for printing or refuses to print it. */
export class PdfPrintError extends Data.TaggedError("PdfPrintError")<{
  readonly operation: "printPdfBlob";
  readonly reason: "LoadTimedOut" | "PrintFailed";
  readonly cause?: unknown;
}> {}

/**
 * Loads a PDF `Blob` into a hidden iframe and invokes the browser print dialog once it loads,
 * removing the iframe and object URL 1 second after the hand-off or failure.
 *
 * @returns Succeeds once the print dialog has been invoked, or fails with `PdfPrintError` when the
 * iframe has not loaded within 30 seconds (a browser that downloads PDFs never loads it) or the
 * browser throws while focusing or printing the iframe.
 */
export function printPdfBlob(blob: Blob): Effect.Effect<void, PdfPrintError> {
  return Effect.acquireUseRelease(
    Effect.sync(() => {
      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";

      // oxlint-disable-next-line react-doctor/no-create-object-url-without-revoke -- the release step below revokes it, even when printing fails.
      return { url: URL.createObjectURL(blob), iframe };
    }),
    ({ url, iframe }) =>
      Effect.callback<void>((resume) => {
        iframe.addEventListener("load", () => resume(Effect.void), { once: true });
        iframe.src = url;
        document.body.append(iframe);
      }).pipe(
        Effect.timeoutOrElse({
          duration: PDF_LOAD_TIMEOUT,
          orElse: () =>
            Effect.fail(new PdfPrintError({ operation: "printPdfBlob", reason: "LoadTimedOut" })),
        }),
        Effect.andThen(
          Effect.try({
            try: () => {
              iframe.contentWindow?.focus();
              iframe.contentWindow?.print();
            },
            catch: (cause) =>
              new PdfPrintError({ operation: "printPdfBlob", reason: "PrintFailed", cause }),
          }),
        ),
      ),
    ({ url, iframe }) =>
      Effect.sync(() => {
        window.setTimeout(() => {
          URL.revokeObjectURL(url);
          iframe.remove();
        }, 1000);
      }),
  );
}

import { Data, Result } from "effect";

/** Expected failure when text is not copied: `Unavailable` without the Clipboard API, `Rejected` when the browser refuses the write. */
export class ClipboardError extends Data.TaggedError("ClipboardError")<{
  readonly operation: "copyText";
  readonly reason: "Unavailable" | "Rejected";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/**
 * Copies `text` to the browser clipboard, translating the `DOMException` the browser rejects a write
 * with and leaving any other error to propagate.
 *
 * @returns Success once the text is copied, or fails with `ClipboardError`.
 */
export async function copyText(text: string): Promise<Result.Result<void, ClipboardError>> {
  const clipboard = globalThis.navigator?.clipboard;

  if (!clipboard) {
    return Result.fail(
      new ClipboardError({
        operation: "copyText",
        reason: "Unavailable",
        message: "The browser has no Clipboard API. Select the text and copy it yourself.",
      }),
    );
  }

  try {
    await clipboard.writeText(text);

    return Result.void;
  } catch (cause) {
    if (!(cause instanceof DOMException)) throw cause;

    return Result.fail(
      new ClipboardError({
        operation: "copyText",
        reason: "Rejected",
        message: "The browser refused the clipboard write. Select the text and copy it yourself.",
        cause,
      }),
    );
  }
}

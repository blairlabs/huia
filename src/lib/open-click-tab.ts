import { Data, Result } from "effect";

/** Expected failure when a receipt tab cannot be opened or navigated. */
export class OpenClickTabError extends Data.TaggedError("OpenClickTabError")<{
  readonly operation: "openUrlInClickTab";
  readonly reason: "PopupBlocked" | "UrlUnavailable" | "LoadFailed";
  readonly message: string;
  readonly cause?: unknown;
}> {}

function openReceiptTab(): Result.Result<Window, OpenClickTabError> {
  const tab = window.open("", "_blank");

  if (!tab) {
    return Result.fail(
      new OpenClickTabError({
        operation: "openUrlInClickTab",
        reason: "PopupBlocked",
        message:
          "Your browser blocked the receipt tab. Allow pop-ups for this site, then try again.",
      }),
    );
  }

  return Result.succeed(tab);
}

/**
 * Opens a blank tab synchronously during a user click and navigates it to the URL returned by
 * `loadUrl`, closing the tab on failure.
 *
 * @returns Success once the tab navigates, or an `OpenClickTabError` when the browser blocks the
 * tab, `loadUrl` returns no URL, or loading the URL rejects.
 * @throws {DOMException} When the browser throws while opening the tab or clearing its opener,
 * after closing a tab that opened.
 */
export async function openUrlInClickTab(
  loadUrl: () => Promise<string | null>,
  unavailableMessage: string,
): Promise<Result.Result<void, OpenClickTabError>> {
  const openedTab = openReceiptTab();

  if (Result.isFailure(openedTab)) return Result.fail(openedTab.failure);

  const tab = openedTab.success;

  try {
    tab.opener = null;
  } catch (defect) {
    tab.close();
    throw defect;
  }

  try {
    const url = await loadUrl();

    if (!url) {
      tab.close();

      return Result.fail(
        new OpenClickTabError({
          operation: "openUrlInClickTab",
          reason: "UrlUnavailable",
          message: unavailableMessage,
        }),
      );
    }

    tab.location.href = url;

    return Result.succeed(undefined);
  } catch (cause) {
    tab.close();

    return Result.fail(
      new OpenClickTabError({
        operation: "openUrlInClickTab",
        reason: "LoadFailed",
        message: "Could not load the receipt link.",
        cause,
      }),
    );
  }
}

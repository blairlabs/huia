import { Data, Result } from "effect";
import type { Theme } from "@/components/theme-context";

/** Expected failure when the browser refuses to persist the theme (storage blocked or full). */
export class ThemeStorageError extends Data.TaggedError("ThemeStorageError")<{
  readonly operation: "persistTheme";
  readonly reason: "StorageUnavailable" | "QuotaExceeded";
  readonly storageKey: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Writes `theme` under `storageKey` in the storage returned by `resolveStorage`, translating the
 * `SecurityError` and `QuotaExceededError` the browser raises when storage is blocked (including
 * when reading `window.localStorage` itself throws) or full, and leaving any other error to propagate.
 *
 * @returns Success once the theme is stored, or fails with `ThemeStorageError`.
 */
export function persistTheme(
  resolveStorage: () => Pick<Storage, "setItem">,
  storageKey: string,
  theme: Theme,
): Result.Result<void, ThemeStorageError> {
  try {
    resolveStorage().setItem(storageKey, theme);

    return Result.void;
  } catch (cause) {
    const reason = storageFailureReason(cause);

    if (reason === null) throw cause;

    return Result.fail(
      new ThemeStorageError({
        operation: "persistTheme",
        reason,
        storageKey,
        message: "The theme could not be saved, so it applies until the page is closed.",
        cause,
      }),
    );
  }
}

function storageFailureReason(cause: unknown): ThemeStorageError["reason"] | null {
  if (!(cause instanceof DOMException)) return null;

  if (cause.name === "SecurityError") return "StorageUnavailable";

  return cause.name === "QuotaExceededError" ? "QuotaExceeded" : null;
}

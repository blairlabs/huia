import { Data, Result } from "effect";
import type { Theme } from "@/components/theme-context";

/** Expected failure when the browser refuses to read or persist the theme (storage blocked or full). */
export class ThemeStorageError extends Data.TaggedError("ThemeStorageError")<{
  readonly operation: "persistTheme" | "readStoredTheme";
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
  return accessStorage(
    "persistTheme",
    storageKey,
    "The theme could not be saved, so it applies until the page is closed.",
    () => resolveStorage().setItem(storageKey, theme),
  );
}

/**
 * Reads the theme stored under `storageKey` in the storage returned by `resolveStorage`,
 * translating the `SecurityError` the browser raises when storage is blocked and leaving any other
 * error to propagate.
 *
 * @returns The stored theme, `null` when none or an unknown value is stored, or fails with `ThemeStorageError`.
 */
export function readStoredTheme(
  resolveStorage: () => Pick<Storage, "getItem">,
  storageKey: string,
): Result.Result<Theme | null, ThemeStorageError> {
  return Result.map(
    accessStorage(
      "readStoredTheme",
      storageKey,
      "The saved theme could not be read because the browser blocked storage, so the default theme applies.",
      () => resolveStorage().getItem(storageKey),
    ),
    (stored) => (stored === "light" || stored === "dark" || stored === "system" ? stored : null),
  );
}

function accessStorage<A>(
  operation: ThemeStorageError["operation"],
  storageKey: string,
  message: string,
  access: () => A,
): Result.Result<A, ThemeStorageError> {
  try {
    return Result.succeed(access());
  } catch (cause) {
    const reason = storageFailureReason(cause);

    if (reason === null) throw cause;

    return Result.fail(new ThemeStorageError({ operation, reason, storageKey, message, cause }));
  }
}

function storageFailureReason(cause: unknown): ThemeStorageError["reason"] | null {
  if (!(cause instanceof DOMException)) return null;

  if (cause.name === "SecurityError") return "StorageUnavailable";

  return cause.name === "QuotaExceededError" ? "QuotaExceeded" : null;
}

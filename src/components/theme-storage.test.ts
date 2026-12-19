import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { persistTheme } from "@/components/theme-storage";
import type { ThemeStorageError } from "@/components/theme-storage";
import { shouldNeverHappen } from "@/shared/defects";

function failureOf(result: Result.Result<void, ThemeStorageError>) {
  return Result.match(result, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (error) => error,
  });
}

function storageThrowing(error: Error) {
  return () => ({
    setItem: () => {
      throw error;
    },
  });
}

test("stores the theme under its key", () => {
  const stored = new Map<string, string>();

  const outcome = persistTheme(
    () => ({ setItem: (key, value) => void stored.set(key, value) }),
    "theme",
    "dark",
  );

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(stored.get("theme")).toBe("dark");
});

test("reports blocked storage as StorageUnavailable", () => {
  const cause = new DOMException("The operation is insecure.", "SecurityError");
  const failure = failureOf(persistTheme(storageThrowing(cause), "theme", "dark"));

  expect(failure._tag).toBe("ThemeStorageError");
  expect(failure).toMatchObject({
    operation: "persistTheme",
    reason: "StorageUnavailable",
    storageKey: "theme",
    cause,
  });
});

test("reports a blocked storage getter as StorageUnavailable", () => {
  const cause = new DOMException("The operation is insecure.", "SecurityError");

  const failure = failureOf(
    persistTheme(
      () => {
        throw cause;
      },
      "theme",
      "dark",
    ),
  );

  expect(failure).toMatchObject({ reason: "StorageUnavailable", cause });
});

test("reports full storage as QuotaExceeded", () => {
  const cause = new DOMException("Quota exceeded", "QuotaExceededError");
  const failure = failureOf(persistTheme(storageThrowing(cause), "theme", "light"));

  expect(failure).toMatchObject({ reason: "QuotaExceeded", cause });
});

test("lets an unrelated error propagate as a defect", () => {
  expect(() => persistTheme(storageThrowing(new TypeError("broken")), "theme", "dark")).toThrow(
    TypeError,
  );
});

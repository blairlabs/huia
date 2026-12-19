import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { pickScreenColor } from "@/components/ui/eye-dropper";
import { shouldNeverHappen } from "@/shared/defects";

function failureOf(result: Awaited<ReturnType<typeof pickScreenColor>>) {
  return Result.match(result, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (error) => error,
  });
}

test("returns the picked colour", async () => {
  const picked = await pickScreenColor(() => Promise.resolve({ sRGBHex: "#336699" }));

  expect(Result.getOrThrow(picked)).toBe("#336699");
});

test("treats the AbortError raised when the user dismisses the dropper as Cancelled", async () => {
  const cause = new DOMException("The user canceled the selection.", "AbortError");
  const failure = failureOf(await pickScreenColor(() => Promise.reject(cause)));

  expect(failure._tag).toBe("EyeDropperError");
  expect(failure).toMatchObject({ operation: "pickScreenColor", reason: "Cancelled", cause });
});

test("treats any other rejection as Failed so it can be reported", async () => {
  const cause = new DOMException("Blocked by policy", "NotAllowedError");
  const failure = failureOf(await pickScreenColor(() => Promise.reject(cause)));

  expect(failure).toMatchObject({ reason: "Failed", cause });
});

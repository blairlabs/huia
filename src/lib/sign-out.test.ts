import { createAuthClient } from "better-auth/client";
import { Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { toastManager } from "@/components/ui/toast";
import { CONNECTION_FAILED_MESSAGE, fetchOrConnectionFailed } from "@/lib/connection";
import { requestSignOut, showSignOutFailure } from "@/lib/sign-out";
import { shouldNeverHappen } from "@/shared/defects";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function failureOf(result: Awaited<ReturnType<typeof requestSignOut>>) {
  return Result.match(result, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (error) => error,
  });
}

test("succeeds when the session ends", async () => {
  const outcome = await requestSignOut({ signOut: () => Promise.resolve({ error: null }) });

  expect(Result.isSuccess(outcome)).toBe(true);
});

test("fails with ServerRefused, keeping the status, when the client returns an error response", async () => {
  const error = { status: 500 };
  const failure = failureOf(await requestSignOut({ signOut: () => Promise.resolve({ error }) }));

  expect(failure._tag).toBe("SignOutError");
  expect(failure).toMatchObject({
    operation: "signOut",
    reason: "ServerRefused",
    status: 500,
    cause: error,
  });
});

test("fails with Rejected, keeping the cause, when the request rejects", async () => {
  const cause = new TypeError("Failed to fetch");
  const failure = failureOf(await requestSignOut({ signOut: () => Promise.reject(cause) }));

  expect(failure).toMatchObject({ reason: "Rejected", status: undefined, cause });
});

const authClient = createAuthClient({
  baseURL: "https://huia.example",
  fetchOptions: { customFetchImpl: fetchOrConnectionFailed },
});

test("tells the person to check their connection when sign-out cannot reach Huia", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");

  showSignOutFailure(failureOf(await requestSignOut(authClient)));

  expect(add).toHaveBeenCalledExactlyOnceWith({ title: CONNECTION_FAILED_MESSAGE, type: "error" });
});

test("keeps the sign-out failure message when Huia refuses", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({}, { status: 500 })));
  const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");

  showSignOutFailure(failureOf(await requestSignOut(authClient)));

  expect(add).toHaveBeenCalledExactlyOnceWith({
    title: "Could not sign out. Try again.",
    type: "error",
  });
});

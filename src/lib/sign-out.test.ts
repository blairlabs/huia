import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { requestSignOut } from "@/lib/sign-out";
import { shouldNeverHappen } from "@/shared/defects";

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

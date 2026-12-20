import { createAuthClient } from "better-auth/client";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { signInErrorMessage, signInRejectedMessage } from "@/features/auth/sign-in-errors";
import { CONNECTION_FAILED_MESSAGE, fetchOrConnectionFailed } from "@/lib/connection";

afterEach(() => {
  vi.unstubAllGlobals();
});

const authClient = createAuthClient({
  baseURL: "https://huia.example",
  fetchOptions: { customFetchImpl: fetchOrConnectionFailed },
});

test("tells the person to check their connection when sign-in cannot reach Huia", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));

  const message = await authClient.signIn
    .email({ email: "ana@example.com", password: "pw" })
    .then(() => "signed in", signInRejectedMessage);

  expect(message).toBe(CONNECTION_FAILED_MESSAGE);
});

test("keeps the wrong password message when Huia answers", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(Response.json({ code: "INVALID_EMAIL_OR_PASSWORD" }, { status: 401 })),
  );

  const result = await authClient.signIn.email({ email: "ana@example.com", password: "pw" });

  expect(signInErrorMessage(result.error?.code, result.error?.status)).toBe(
    "That email and password don't match an account.",
  );
});

test("keeps the generic message for any other rejection", () => {
  expect(signInRejectedMessage(new Error("Hook failed"))).toBe("Could not sign you in. Try again.");
});

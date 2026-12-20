import { createAuthClient } from "better-auth/client";
import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  consentErrorMessage,
  consentErrorSchema,
  consentRejectedMessage,
} from "@/features/auth/consent-errors";
import { CONNECTION_FAILED_MESSAGE, fetchOrConnectionFailed } from "@/lib/connection";

afterEach(() => {
  vi.unstubAllGlobals();
});

const authClient = createAuthClient({
  baseURL: "https://huia.example",
  fetchOptions: { customFetchImpl: fetchOrConnectionFailed },
});

function answerConsent() {
  return authClient.$fetch("/oauth2/consent", { method: "POST", body: { accept: true } });
}

test("tells the person to check their connection when consent cannot reach Huia", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));

  const message = await answerConsent().then(() => "answered", consentRejectedMessage);

  expect(message).toBe(CONNECTION_FAILED_MESSAGE);
});

test("keeps the provider's message when Huia refuses the answer", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(Response.json({ error_description: "Consent expired" }, { status: 400 })),
  );

  const result = await answerConsent();

  expect(consentErrorMessage(consentErrorSchema.safeParse(result.error).data)).toBe(
    "Consent expired",
  );
});

test("keeps the generic message for any other rejection", () => {
  expect(consentRejectedMessage(new Error("Hook failed"))).toBe(
    "Could not record your answer. Try again.",
  );
});

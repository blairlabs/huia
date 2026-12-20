import { afterEach, expect, test, vi } from "vite-plus/test";
import { toastManager } from "@/components/ui/toast";
import { SpamCheckError } from "@/features/verification/spam-check-error";
import { VerificationCodeRequestError } from "@/features/verification/use-verification-code-request";
import { showVerificationCodeRequestFailure } from "@/features/verification/verification-code-request-feedback";

afterEach(() => {
  vi.restoreAllMocks();
});

function requestError(
  reason: VerificationCodeRequestError["reason"],
): VerificationCodeRequestError {
  return new VerificationCodeRequestError({
    operation: "requestVerificationCode",
    reason,
    eventSlug: "launch",
    message: "Diagnostic message",
  });
}

test("tells the person to check their connection when Huia cannot be reached", () => {
  const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");

  showVerificationCodeRequestFailure(
    requestError("Unreachable"),
    "Could not send a verification code",
  );

  expect(add).toHaveBeenCalledExactlyOnceWith({
    title: "Couldn't reach Huia. Check your connection and try again.",
    type: "error",
  });
});

test("shows the fallback when the request fails without a refusal", () => {
  const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");

  showVerificationCodeRequestFailure(requestError("Failed"), "Could not send a verification code");

  expect(add).toHaveBeenCalledExactlyOnceWith({
    title: "Could not send a verification code",
    type: "error",
  });
});

test.each([
  { reason: "NotReady" as const, title: "The spam check is still loading. Try again." },
  { reason: "Failed" as const, title: "The spam check failed. Try again." },
])("a $reason spam check shows its copy, not the diagnostic", ({ reason, title }) => {
  const add = vi.spyOn(toastManager, "add").mockReturnValue("toast-id");

  showVerificationCodeRequestFailure(
    new SpamCheckError({ operation: "solveSpamCheck", reason, message: "Diagnostic message" }),
    "Could not send a verification code",
  );

  expect(add).toHaveBeenCalledExactlyOnceWith({ title, type: "error" });
});

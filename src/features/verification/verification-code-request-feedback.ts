import { Match } from "effect";
import type { SpamCheckError } from "@/features/verification/spam-check-error";
import type {
  VerificationCodeRequestError,
  VerificationCodeRequestFailure,
} from "@/features/verification/use-verification-code-request";
import { CONNECTION_FAILED_MESSAGE } from "@/lib/connection";
import { toast, toastError } from "@/lib/toast";
import { casesHandled } from "@/shared/defects";

function showSpamCheckFailure(error: SpamCheckError, fallback: string): void {
  switch (error.reason) {
    case "NotReady":
      toast.error("The spam check is still loading. Try again.");
      break;
    case "Failed":
      toast.error("The spam check failed. Try again.");
      break;
    case "LoadFailed":
      toastError(error, fallback);
      break;
    default:
      casesHandled(error.reason);
  }
}

function showRequestFailure(error: VerificationCodeRequestError, fallback: string): void {
  switch (error.reason) {
    case "Refused":
      toast.error(error.message);
      break;
    case "Unreachable":
      toast.error(CONNECTION_FAILED_MESSAGE);
      break;
    case "Failed":
    case "UnexpectedResponse":
      toastError(error, fallback);
      break;
    default:
      casesHandled(error.reason);
  }
}

/**
 * Shows the failure toast for a Verification code request, using the refusal, spam check or
 * connection message when the person can act on it and reporting other failures behind `fallback`.
 */
export function showVerificationCodeRequestFailure(
  error: VerificationCodeRequestFailure,
  fallback: string,
): void {
  Match.valueTags(error, {
    SpamCheckError: (spamCheck) => showSpamCheckFailure(spamCheck, fallback),
    VerificationCodeRequestError: (request) => showRequestFailure(request, fallback),
  });
}

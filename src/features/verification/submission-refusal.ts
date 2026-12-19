import type { VerificationCodeRejected } from "@/convex/lib/verificationCodes";
import { ALLOWLIST_UNAVAILABLE_MESSAGE } from "@/shared/allowlist";
import type { AllowlistRefusal } from "@/shared/allowlist";

type MessageRefusal =
  | VerificationCodeRejected
  | Extract<AllowlistRefusal, { kind: "allowlist-unavailable" }>;

/** Return the user-facing message for a rejected Verification code or an unavailable Allowlist check. */
export function submissionRefusalMessage(refusal: MessageRefusal): string {
  return refusal.kind === "code-rejected" ? refusal.message : ALLOWLIST_UNAVAILABLE_MESSAGE;
}

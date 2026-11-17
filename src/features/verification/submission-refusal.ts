import type { VerificationCodeRejected } from "@/convex/lib/verificationCodes";
import { ALLOWLIST_UNAVAILABLE_MESSAGE, type AllowlistRefusal } from "@/shared/allowlist";

type MessageRefusal =
  | VerificationCodeRejected
  | Extract<AllowlistRefusal, { kind: "allowlist-unavailable" }>;

export function submissionRefusalMessage(refusal: MessageRefusal): string {
  return refusal.kind === "code-rejected" ? refusal.message : ALLOWLIST_UNAVAILABLE_MESSAGE;
}

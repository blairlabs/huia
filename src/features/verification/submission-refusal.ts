import type { VerificationCodeRejected } from "@/convex/lib/verificationCodes";
import { ALLOWLIST_UNAVAILABLE_MESSAGE, type AllowlistRefusal } from "@/shared/allowlist";

export function submissionRefusalMessage(
  refusal: VerificationCodeRejected | AllowlistRefusal,
): string {
  switch (refusal.kind) {
    case "code-rejected":
      return refusal.message;
    case "allowlist-unavailable":
      return ALLOWLIST_UNAVAILABLE_MESSAGE;
    case "not-allowlisted":
      return `${refusal.email} isn't on the Allowlist. ${refusal.message}`;
  }
}

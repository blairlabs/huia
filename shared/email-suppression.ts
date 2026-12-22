import type { Doc } from "@/convex/_generated/dataModel";
import { casesHandled } from "@/shared/defects";

/** Stored reason Huia stops emailing an address: a permanent bounce or a spam complaint. */
export type EmailSuppressionReason = Doc<"emailSuppressions">["reason"];

/**
 * Maps a suppression to the reason stored on a failed Notification or Waitlist Entry.
 *
 * @throws {Error} If the runtime suppression reason is unsupported.
 */
export function emailSuppressionFailureReason(
  reason: EmailSuppressionReason,
): "email-suppressed-bounce" | "email-suppressed-complaint" {
  switch (reason) {
    case "hard_bounce":
      return "email-suppressed-bounce";
    case "complaint":
      return "email-suppressed-complaint";
    default:
      return casesHandled(reason, "Unknown email suppression reason");
  }
}

/**
 * Explains why a suppressed address was not emailed.
 *
 * @throws {Error} If the runtime suppression reason is unsupported.
 */
export function emailSuppressionMessage(reason: EmailSuppressionReason): string {
  switch (reason) {
    case "hard_bounce":
      return "Email not sent: this address bounced permanently";
    case "complaint":
      return "Email not sent: this address marked an earlier email as spam";
    default:
      return casesHandled(reason, "Unknown email suppression reason");
  }
}

import type { Doc } from "@/convex/_generated/dataModel";
import { casesHandled } from "@/shared/defects";
import { emailSuppressionMessage } from "@/shared/email-suppression";

/** Why a Waitlist opening email was not sent. */
export type WaitlistNotificationFailure = NonNullable<
  Doc<"waitlistEntries">["notificationFailure"]
>;

/** Explain a Waitlist Entry's recorded failure for the CSV export and MCP, or `null` when it has none. */
export function waitlistNotificationError(
  entry: Pick<Doc<"waitlistEntries">, "notificationFailure">,
): string | null {
  const failure = entry.notificationFailure;

  if (failure === undefined) return null;

  switch (failure.reason) {
    case "email-not-configured":
      return "Email delivery is not configured";
    case "email-not-queued":
      return "Email could not be queued";
    case "email-suppressed-bounce":
      return emailSuppressionMessage("hard_bounce");
    case "email-suppressed-complaint":
      return emailSuppressionMessage("complaint");
    default:
      return casesHandled(failure.reason, "Unknown Waitlist notification failure reason");
  }
}

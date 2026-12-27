import type { Doc } from "@/convex/_generated/dataModel";
import { casesHandled } from "@/shared/defects";
import { emailSuppressionMessage } from "@/shared/email-suppression";

/** Why a Waitlist opening email was not sent. */
export type WaitlistNotificationFailure = NonNullable<
  Doc<"waitlistEntries">["notificationFailure"]
>;

/** Stored failure fields of a Waitlist Entry, including the legacy text. */
export type WaitlistNotificationFailureSource = Pick<
  Doc<"waitlistEntries">,
  "notificationFailure" | "notificationError"
>;

/** Read a Waitlist Entry's recorded failure, or `null` when it has none. An entry with only the legacy `notificationError` text reads as `email-not-queued`. */
export function waitlistNotificationFailure(
  entry: WaitlistNotificationFailureSource,
): WaitlistNotificationFailure | null {
  if (entry.notificationFailure !== undefined) return entry.notificationFailure;

  return entry.notificationError === undefined ? null : { reason: "email-not-queued" };
}

/** Derive a Waitlist Entry's notification status. An email being sent now, or a failure since the person was last told, takes precedence over that they were told. */
export function waitlistNotificationStatus(
  entry: Pick<Doc<"waitlistEntries">, "notificationQueuedAt" | "notifiedAt"> &
    WaitlistNotificationFailureSource,
): "idle" | "queued" | "notified" | "failed" {
  if (entry.notificationQueuedAt !== undefined) return "queued";

  if (waitlistNotificationFailure(entry) !== null) return "failed";

  return entry.notifiedAt === undefined ? "idle" : "notified";
}

/** Explain a Waitlist Entry's recorded failure for the CSV export and MCP, or `null` when it has none. */
export function waitlistNotificationError(entry: WaitlistNotificationFailureSource): string | null {
  const failure = waitlistNotificationFailure(entry);

  if (failure === null) return null;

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

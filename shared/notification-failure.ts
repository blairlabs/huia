import type { Doc } from "@/convex/_generated/dataModel";
import type { NotificationConnection } from "@/shared/notification-settings";
import { casesHandled } from "@/shared/defects";

/** Why a Notification delivery or verification email failed, with the provider's HTTP status and redacted text where it gave them. */
export type NotificationFailure = NonNullable<Doc<"notifications">["lastFailure"]>;

/** Where a failure is shown: a delivery or test message, or the verification email whose retry is resending the code. */
export type NotificationFailureContext = "delivery" | "verification";

type NotificationChannel = NotificationConnection["channel"];

const SERVICE_NAMES = {
  discord: "Discord",
  pushover: "Pushover",
  email: "The email provider",
} satisfies Record<NotificationChannel, string>;

const CONNECTION_DETAILS = {
  discord: "webhook URL",
  pushover: "user key and application token",
  email: "address",
} satisfies Record<NotificationChannel, string>;

const RETRY_STEPS = {
  delivery: "send a test message",
  verification: "resend the code",
} satisfies Record<NotificationFailureContext, string>;

/** Explain a failure to an Admin and end with the next step they can take in Huia. */
export function notificationFailureMessage(
  failure: NotificationFailure,
  channel: NotificationChannel,
  context: NotificationFailureContext,
): string {
  const service = SERVICE_NAMES[channel];
  const retry = RETRY_STEPS[context];

  switch (failure.reason) {
    case "unreachable":
      return `${service} could not be reached. Wait a few minutes, then ${retry}.`;
    case "rate-limited":
      return `${service} is limiting messages (HTTP ${failure.status}). Wait a few minutes, then ${retry}.`;
    case "provider-error":
      return `${service} had a problem (HTTP ${failure.status}). Wait a few minutes, then ${retry}.`;
    case "rejected":
      return `${service} refused the message (HTTP ${failure.status}). Edit the notification to check its ${CONNECTION_DETAILS[channel]}.`;
    case "email-not-configured":
      return "Email delivery is not configured. Ask the person who runs Huia to set it up.";
    case "email-rejected":
      return `The email provider refused the email. Check the address, then ${retry}.`;
    case "email-failed":
      return `The email could not be delivered. Check the address, then ${retry}.`;
    case "email-bounced":
      return "The email bounced. Edit the notification to correct the address.";
    case "email-complained":
      return "The recipient marked the email as spam. Edit the notification to use a different address.";
    case "email-suppressed-bounce":
      return "This address bounced before, so Huia no longer emails it. Edit the notification to use a different address.";
    case "email-suppressed-complaint":
      return "This address marked an earlier email as spam, so Huia no longer emails it. Edit the notification to use a different address.";
    default:
      return casesHandled(failure);
  }
}

/** Quote the provider's own redacted text, or `null` when it gave none. */
export function notificationFailureDetail(
  failure: NotificationFailure,
  channel: NotificationChannel,
): string | null {
  if (!("detail" in failure) || failure.detail === undefined) return null;

  return `${SERVICE_NAMES[channel]} said: ${failure.detail}`;
}

import type { Doc } from "@/convex/_generated/dataModel";
import { cutText } from "@/shared/cut-text";
import type { NotificationFailure } from "@/shared/notification-failure";

const DETAIL_MAX_CHARS = 300;
const DISCORD_WEBHOOK_IN_TEXT = /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/\S+/giu;

function redactDetail(notification: Doc<"notifications">, value: string): string {
  let detail = value.replaceAll(DISCORD_WEBHOOK_IN_TEXT, "[Discord webhook]");

  if (notification.connection.channel === "pushover") {
    detail = detail
      .replaceAll(notification.connection.appToken, "[Pushover application token]")
      .replaceAll(notification.connection.userKey, "[Pushover user key]");
  }

  if (notification.connection.channel === "email") {
    detail = detail.replaceAll(notification.connection.address, "[email address]");
  }

  return cutText(detail, DETAIL_MAX_CHARS);
}

/** Scrub Discord webhook URLs, Pushover credentials, and email addresses from a failure's provider `detail`, then cap it at 300 characters. */
export function redactNotificationFailure(
  notification: Doc<"notifications">,
  failure: NotificationFailure,
): NotificationFailure {
  if (!("detail" in failure) || failure.detail === undefined) return failure;

  return { ...failure, detail: redactDetail(notification, failure.detail) };
}

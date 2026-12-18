import type { Doc } from "@/convex/_generated/dataModel";

const ERROR_MAX_CHARS = 300;
const DISCORD_WEBHOOK_IN_TEXT = /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/\S+/giu;

/** Scrub Discord webhook URLs, Pushover credentials, and email addresses from an error string and cap its length at 300 characters. */
export function redactNotificationError(notification: Doc<"notifications">, value: string): string {
  let error = value.replaceAll(DISCORD_WEBHOOK_IN_TEXT, "[Discord webhook]");

  if (notification.connection.channel === "pushover") {
    error = error
      .replaceAll(notification.connection.appToken, "[Pushover application token]")
      .replaceAll(notification.connection.userKey, "[Pushover user key]");
  }

  if (notification.connection.channel === "email") {
    error = error.replaceAll(notification.connection.address, "[email address]");
  }

  return error.slice(0, ERROR_MAX_CHARS);
}

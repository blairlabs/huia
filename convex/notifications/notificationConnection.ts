import type { Doc } from "@/convex/_generated/dataModel";
import type { NotificationConnection } from "@/shared/notification-settings";
import { isEmailVerified } from "@/shared/notification-verification";
import { parseDiscordWebhookUrl } from "@/shared/notification-discord";
import { parseNotificationEmailAddress } from "@/shared/notification-email";
import { parsePushoverAppToken, parsePushoverUserKey } from "@/shared/notification-pushover";
import { casesHandled } from "@/shared/defects";

/** Re-parse and validate a stored Notification's channel connection details, returning null if any field is invalid. */
export function connectionFromNotification(
  notification: Doc<"notifications">,
): NotificationConnection | null {
  switch (notification.connection.channel) {
    case "discord": {
      const webhookUrl = parseDiscordWebhookUrl(notification.connection.webhookUrl);

      return webhookUrl ? { channel: "discord", webhookUrl } : null;
    }

    case "pushover": {
      const appToken = parsePushoverAppToken(notification.connection.appToken);
      const userKey = parsePushoverUserKey(notification.connection.userKey);

      return appToken && userKey ? { channel: "pushover", appToken, userKey } : null;
    }

    case "email": {
      const address = parseNotificationEmailAddress(notification.connection.address);

      return address ? { channel: "email", address } : null;
    }

    default:
      return casesHandled(notification.connection);
  }
}

/** Return whether a Notification meets the verification requirement for delivery (prior email verification for email channels); does not validate its connection details. */
export function isNotificationReadyToDeliver(notification: Doc<"notifications">): boolean {
  return notification.connection.channel !== "email" || isEmailVerified(notification);
}

/** Compute a canonical string key identifying a Notification connection's channel and target credentials for change detection. */
export function notificationFingerprint(connection: NotificationConnection): string {
  switch (connection.channel) {
    case "discord":
      return `discord:${connection.webhookUrl}`;
    case "pushover":
      return `pushover:${connection.appToken}:${connection.userKey}`;
    case "email":
      return `email:${connection.address}`;
    default:
      return casesHandled(connection);
  }
}

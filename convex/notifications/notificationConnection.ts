import type { Doc } from "@/convex/_generated/dataModel";
import type { NotificationConnection } from "@/shared/notification-settings";
import { isEmailVerified } from "@/shared/notification-verification";
import { parseDiscordWebhookUrl } from "@/shared/notification-discord";
import { parseNotificationEmailAddress } from "@/shared/notification-email";
import { parsePushoverAppToken, parsePushoverUserKey } from "@/shared/notification-pushover";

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
  }
}

export function isNotificationReadyToDeliver(notification: Doc<"notifications">): boolean {
  return notification.connection.channel !== "email" || isEmailVerified(notification);
}

export function notificationFingerprint(connection: NotificationConnection): string {
  switch (connection.channel) {
    case "discord":
      return `discord:${connection.webhookUrl}`;
    case "pushover":
      return `pushover:${connection.appToken}:${connection.userKey}`;
    case "email":
      return `email:${connection.address}`;
  }
}

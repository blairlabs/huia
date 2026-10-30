import type { Doc } from "../_generated/dataModel";
import type { NotificationChannel } from "./notificationChannels";
import { parseDiscordWebhookUrl } from "@/shared/notification-discord";
import { parseNotificationEmailAddress } from "@/shared/notification-email";
import { parsePushoverAppToken, parsePushoverUserKey } from "@/shared/notification-pushover";

export type NotificationConnection =
  | { channel: "discord"; webhookUrl: string }
  | { channel: "pushover"; appToken: string; userKey: string }
  | { channel: "email"; address: string };

export type NotificationConnectionInput = {
  channel: NotificationChannel;
  webhookUrl?: string;
  appToken?: string;
  userKey?: string;
  address?: string;
};

export type NotificationConnectionValidation =
  | { ok: true; connection: NotificationConnection }
  | { ok: false; error: string };

export function validateNotificationConnection(
  input: NotificationConnectionInput,
): NotificationConnectionValidation {
  switch (input.channel) {
    case "discord": {
      const webhookUrl = parseDiscordWebhookUrl(input.webhookUrl ?? "");

      if (!webhookUrl) return { ok: false, error: "Enter a Discord webhook URL" };

      return { ok: true, connection: { channel: "discord", webhookUrl } };
    }

    case "pushover": {
      const appToken = parsePushoverAppToken(input.appToken ?? "");

      if (!appToken) return { ok: false, error: "Enter a Pushover application token" };

      const userKey = parsePushoverUserKey(input.userKey ?? "");

      if (!userKey) return { ok: false, error: "Enter a Pushover user key" };

      return { ok: true, connection: { channel: "pushover", appToken, userKey } };
    }

    case "email": {
      const address = parseNotificationEmailAddress(input.address ?? "");

      if (!address) return { ok: false, error: "Enter an email address" };

      return { ok: true, connection: { channel: "email", address } };
    }

    default: {
      const unknown: never = input.channel;
      throw new Error(`Unknown notification channel: ${String(unknown)}`);
    }
  }
}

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
  return notification.connection.channel !== "email" || notification.emailVerifiedAt !== undefined;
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

import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

/**
 * A Notification as returned by the notifications management query, including its connection,
 * verification state and enabled events.
 */
export type NotificationRecord = FunctionReturnType<typeof api.notifications.manage.list>[number];

/**
 * Display label for a Notification channel.
 */
export function notificationChannelLabel(channel: NotificationRecord["connection"]["channel"]) {
  switch (channel) {
    case "discord":
      return "Discord";
    case "pushover":
      return "Pushover";
    case "email":
      return "Email";
  }
}

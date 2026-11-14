import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type NotificationRecord = FunctionReturnType<typeof api.notifications.manage.list>[number];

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

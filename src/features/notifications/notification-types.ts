import type { Doc } from "@/convex/_generated/dataModel";

export type NotificationRecord = Doc<"notifications">;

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

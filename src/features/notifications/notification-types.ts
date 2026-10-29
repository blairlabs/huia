import type { Doc } from "@/convex/_generated/dataModel";

export type NotificationRecord = Doc<"notifications">;

export function notificationChannelLabel(channel: NotificationRecord["connection"]["channel"]) {
  return channel === "discord" ? "Discord" : "Pushover";
}

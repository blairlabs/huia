import type { Doc } from "@/convex/_generated/dataModel";
import type { EmailVerificationView } from "@/shared/notification-verification";

export type NotificationRecord = Omit<Doc<"notifications">, "verification"> & {
  verification: EmailVerificationView;
};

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

import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { NotificationBrand } from "@/shared/notification-content";
import type { NotificationConnection } from "@/shared/notification-settings";
import {
  connectionFromNotification,
  notificationFingerprint,
} from "@/convex/notifications/notificationConnection";

/** Validated Notification destination with its channel connection details, branding metadata, connection fingerprint, and verification status. */
export type NotificationTarget = {
  notificationId: Id<"notifications">;
  connection: NotificationConnection;
  brand: NotificationBrand;
  fingerprint: string;
  verified: boolean;
};

/** Computes the channel connection fingerprint for a stored Notification document, or returns `null` if its connection details are invalid. */
export function storedFingerprint(notification: Doc<"notifications">): string | null {
  const connection = connectionFromNotification(notification);

  return connection ? notificationFingerprint(connection) : null;
}

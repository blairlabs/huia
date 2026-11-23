import type { Doc, Id } from "@/convex/_generated/dataModel";
import { emailBrandFor, emailBrandValidator } from "@/convex/lib/emailBrand";
import type { NotificationBrand } from "@/shared/notification-content";
import type { NotificationConnection } from "@/shared/notification-settings";
import {
  connectionFromNotification,
  notificationFingerprint,
} from "@/convex/notifications/notificationConnection";

export const notificationBrandValidator = emailBrandValidator;

export type NotificationTarget = {
  notificationId: Id<"notifications">;
  connection: NotificationConnection;
  brand: NotificationBrand;
  fingerprint: string;
  verified: boolean;
};

export const brandFor = emailBrandFor;

export function storedFingerprint(notification: Doc<"notifications">): string | null {
  const connection = connectionFromNotification(notification);

  return connection ? notificationFingerprint(connection) : null;
}

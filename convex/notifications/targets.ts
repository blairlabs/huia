import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { NotificationBrand } from "@/shared/notification-content";
import type { NotificationConnection } from "@/shared/notification-settings";
import { connectionFromNotification, notificationFingerprint } from "./notificationConnection";

export type NotificationTarget = {
  notificationId: Id<"notifications">;
  connection: NotificationConnection;
  brand: NotificationBrand;
  fingerprint: string;
  verified: boolean;
};

export async function brandFor(ctx: QueryCtx, org: Doc<"organizations">) {
  const [iconUrl, logoUrl] = await Promise.all([
    org.iconStorageId ? ctx.storage.getUrl(org.iconStorageId) : Promise.resolve(null),
    org.logoStorageId ? ctx.storage.getUrl(org.logoStorageId) : Promise.resolve(null),
  ]);

  return {
    name: org.name,
    accentColor: org.accentColor,
    iconUrl,
    logoUrl,
  };
}

export function storedFingerprint(notification: Doc<"notifications">): string | null {
  const connection = connectionFromNotification(notification);

  return connection ? notificationFingerprint(connection) : null;
}

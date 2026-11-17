import { internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import type { NotificationEventType } from "@/shared/notification-events";
import { MAX_NOTIFICATIONS_PER_ORG } from "@/convex/notifications/notificationLimits";
import { isNotificationReadyToDeliver } from "@/convex/notifications/notificationConnection";
import type { NotificationMessage } from "@/convex/notifications/notificationMessage";

export async function notificationsForOrg(ctx: QueryCtx, orgId: Id<"organizations">) {
  return await ctx.db
    .query("notifications")
    .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
    .take(MAX_NOTIFICATIONS_PER_ORG);
}

export async function deliverableNotifications(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  kind: NotificationEventType,
) {
  return (await notificationsForOrg(ctx, orgId)).filter(
    (notification) =>
      notification.enabledEvents.includes(kind) && isNotificationReadyToDeliver(notification),
  );
}

export async function scheduleNotificationEvent(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">;
    kind: NotificationEventType;
    message: NotificationMessage;
  },
): Promise<number> {
  const notifications = await deliverableNotifications(ctx, args.orgId, args.kind);

  for (const notification of notifications) {
    await ctx.scheduler.runAfter(0, internal.notifications.delivery.deliver, {
      notificationId: notification._id,
      kind: args.kind,
      message: args.message,
      attempt: 0,
      deliveryId: crypto.randomUUID(),
    });
  }

  return notifications.length;
}

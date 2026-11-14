import { internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import type { NotificationEventType } from "@/shared/notification-events";
import { MAX_NOTIFICATIONS_PER_ORG } from "@/convex/notifications/notificationLimits";
import { isNotificationReadyToDeliver } from "@/convex/notifications/notificationConnection";
import type { NotificationMessage } from "@/convex/notifications/notificationMessage";

export async function scheduleNotificationEvent(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">;
    kind: NotificationEventType;
    message: NotificationMessage;
  },
): Promise<void> {
  const notifications = await ctx.db
    .query("notifications")
    .withIndex("by_orgId", (q) => q.eq("orgId", args.orgId))
    .take(MAX_NOTIFICATIONS_PER_ORG);

  for (const notification of notifications) {
    if (!notification.enabledEvents.includes(args.kind)) continue;

    if (!isNotificationReadyToDeliver(notification)) continue;

    await ctx.scheduler.runAfter(0, internal.notifications.delivery.deliver, {
      notificationId: notification._id,
      kind: args.kind,
      message: args.message,
      attempt: 0,
      deliveryId: crypto.randomUUID(),
    });
  }
}

import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { NotificationEventType } from "./notificationEvents";
import { MAX_NOTIFICATIONS_PER_ORG } from "./notificationLimits";

export async function scheduleNotificationEvent(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">;
    eventId: Id<"events">;
    kind: NotificationEventType;
    participantName: string;
  },
): Promise<void> {
  const notifications = await ctx.db
    .query("notifications")
    .withIndex("by_orgId", (q) => q.eq("orgId", args.orgId))
    .take(MAX_NOTIFICATIONS_PER_ORG);

  for (const notification of notifications) {
    if (!notification.enabledEvents.includes(args.kind)) continue;

    await ctx.scheduler.runAfter(0, internal.notifications.deliver, {
      notificationId: notification._id,
      eventId: args.eventId,
      kind: args.kind,
      participantName: args.participantName,
      attempt: 0,
    });
  }
}

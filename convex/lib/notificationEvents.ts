import { v, type Infer } from "convex/values";

export const notificationEventType = v.union(
  v.literal("registration.created"),
  v.literal("waitlist.joined"),
);

export type NotificationEventType = Infer<typeof notificationEventType>;

export const NOTIFICATION_EVENT_ORDER: readonly NotificationEventType[] = [
  "registration.created",
  "waitlist.joined",
];

export function normalizeNotificationEvents(
  values: readonly NotificationEventType[],
): NotificationEventType[] {
  return NOTIFICATION_EVENT_ORDER.filter((kind) => values.includes(kind));
}

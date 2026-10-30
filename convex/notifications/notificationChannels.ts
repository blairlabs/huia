import { v, type Infer } from "convex/values";

export const notificationChannel = v.union(
  v.literal("discord"),
  v.literal("pushover"),
  v.literal("email"),
);

export type NotificationChannel = Infer<typeof notificationChannel>;

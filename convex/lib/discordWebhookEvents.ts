import { v, type Infer } from "convex/values";

export const discordWebhookEventType = v.union(
  v.literal("registration.created"),
  v.literal("waitlist.joined"),
);

export type DiscordWebhookEventType = Infer<typeof discordWebhookEventType>;

export const DISCORD_WEBHOOK_EVENT_ORDER: readonly DiscordWebhookEventType[] = [
  "registration.created",
  "waitlist.joined",
];

export function normalizeDiscordWebhookEventTypes(
  values: readonly DiscordWebhookEventType[],
): DiscordWebhookEventType[] {
  return DISCORD_WEBHOOK_EVENT_ORDER.filter((kind) => values.includes(kind));
}

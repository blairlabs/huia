import { v, type Infer } from "convex/values";

/** The events a connected webhook can announce. */
export const discordWebhookEventType = v.union(
  v.literal("registration.created"),
  v.literal("waitlist.joined"),
);

export type DiscordWebhookEventType = Infer<typeof discordWebhookEventType>;

/** Storage and display order, so a saved webhook never depends on toggle order. */
export const DISCORD_WEBHOOK_EVENT_ORDER: readonly DiscordWebhookEventType[] = [
  "registration.created",
  "waitlist.joined",
];

export function normalizeDiscordWebhookEventTypes(
  values: readonly DiscordWebhookEventType[],
): DiscordWebhookEventType[] {
  return DISCORD_WEBHOOK_EVENT_ORDER.filter((kind) => values.includes(kind));
}

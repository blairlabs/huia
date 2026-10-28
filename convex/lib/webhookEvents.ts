import { v, type Infer } from "convex/values";

/** The events a connected webhook can announce. */
export const webhookEventType = v.union(
  v.literal("registration.created"),
  v.literal("waitlist.joined"),
);

export type WebhookEventType = Infer<typeof webhookEventType>;

/** Storage and display order, so a saved webhook never depends on toggle order. */
export const WEBHOOK_EVENT_ORDER: readonly WebhookEventType[] = [
  "registration.created",
  "waitlist.joined",
];

export function normalizeWebhookEventTypes(
  values: readonly WebhookEventType[],
): WebhookEventType[] {
  return WEBHOOK_EVENT_ORDER.filter((kind) => values.includes(kind));
}

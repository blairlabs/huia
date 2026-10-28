import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { WebhookEventType } from "./webhookEvents";

/**
 * Schedules a webhook delivery from the registration/waitlist transaction.
 * Delivery owns retries and status, so a Discord outage never fails the
 * mutation. Only the participant's name is passed — never an email or answer.
 */
export async function scheduleWebhookEvent(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">;
    eventId: Id<"events">;
    kind: WebhookEventType;
    participantName: string;
  },
): Promise<void> {
  // `.first()` rather than `.unique()`: a duplicate row from a concurrent first
  // save must not fail the registration that triggers this.
  const webhook = await ctx.db
    .query("webhooks")
    .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
    .first();

  if (!webhook || !webhook.enabledEvents.includes(args.kind)) return;

  await ctx.scheduler.runAfter(0, internal.webhooks.deliver, {
    orgId: args.orgId,
    eventId: args.eventId,
    kind: args.kind,
    participantName: args.participantName,
    attempt: 0,
  });
}

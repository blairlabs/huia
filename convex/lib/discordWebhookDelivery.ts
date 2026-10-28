import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { DiscordWebhookEventType } from "./discordWebhookEvents";

/**
 * Schedules a webhook delivery from the registration/waitlist transaction.
 * Delivery owns retries and status, so a Discord outage never fails the
 * mutation. Only the participant's name is passed — never an email or answer.
 */
export async function scheduleDiscordWebhookEvent(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">;
    eventId: Id<"events">;
    kind: DiscordWebhookEventType;
    participantName: string;
  },
): Promise<void> {
  // The settings mutation keeps exactly one row per Organisation; `.unique()`
  // makes an unexpected duplicate explicit rather than silently choosing one.
  const webhook = await ctx.db
    .query("discordWebhooks")
    .withIndex("by_orgId", (q) => q.eq("orgId", args.orgId))
    .unique();

  if (!webhook || !webhook.enabledEvents.includes(args.kind)) return;

  await ctx.scheduler.runAfter(0, internal.discordWebhooks.deliver, {
    orgId: args.orgId,
    eventId: args.eventId,
    kind: args.kind,
    participantName: args.participantName,
    attempt: 0,
  });
}

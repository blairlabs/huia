import { ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { requireAdmin } from "@/convex/lib/auth";
import {
  deriveEventLifecycle,
  isPublicEventStatus,
  type EventLifecycle,
} from "@/shared/event-status";

export async function getPublicEventBySlug(
  ctx: QueryCtx | MutationCtx,
  eventSlug: string,
): Promise<{ org: Doc<"organizations">; event: Doc<"events"> } | null> {
  const event = await ctx.db
    .query("events")
    .withIndex("by_slug", (q) => q.eq("slug", eventSlug))
    .unique();

  if (!event || event.deletingAt !== undefined || !isPublicEventStatus(event.status)) return null;
  const org = await ctx.db.get("organizations", event.orgId);

  if (!org) return null;

  return { org, event };
}

export async function requirePublicEventBySlug(
  ctx: QueryCtx | MutationCtx,
  eventSlug: string,
): Promise<{ org: Doc<"organizations">; event: Doc<"events"> }> {
  const found = await getPublicEventBySlug(ctx, eventSlug);

  if (!found) throw new ConvexError("Event not found");

  return found;
}

export function assertEventLifecycle(event: Doc<"events">): EventLifecycle {
  const lifecycle = deriveEventLifecycle(event.status);

  if (event.isPublic !== lifecycle.isPublic) {
    throw new ConvexError("Event visibility does not match its status");
  }

  if (!lifecycle.previewLinkAvailable && event.previewToken !== undefined) {
    throw new ConvexError("Only a draft can have a preview link");
  }

  return lifecycle;
}

export async function getEventWithMembership(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"events"> | null> {
  const event = await ctx.db.get("events", eventId);

  if (!event) return null;
  await requireAdmin(ctx, event.orgId);

  return event;
}

export async function requireEventWithMembership(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"events">> {
  const event = await getEventWithMembership(ctx, eventId);

  if (!event) throw new ConvexError("Event not found");

  return event;
}

export function eventCountsAfterDeletes(
  event: Doc<"events">,
  deleted: { registrations: number; checkedIn: number; releasedRegistrations?: number },
) {
  return {
    registeredCount: Math.max(0, event.registeredCount - deleted.registrations),
    releasedRegistrationCount: Math.max(
      0,
      (event.releasedRegistrationCount ?? 0) - (deleted.releasedRegistrations ?? 0),
    ),
    checkedInCount: Math.max(0, event.checkedInCount - deleted.checkedIn),
    updatedAt: Date.now(),
  };
}

export async function requireEventEditable(
  ctx: MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"events">> {
  return await requireEventWithMembership(ctx, eventId);
}

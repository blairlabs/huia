import { ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { requireMembership } from "@/convex/lib/auth";

// Load an event and authorise the caller as a member of its organisation.
// Returns null when the event does not exist, for read paths that surface a
// "not found" by returning empty rather than throwing.
export async function getEventWithMembership(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"events"> | null> {
  const event = await ctx.db.get(eventId);
  if (!event) return null;
  await requireMembership(ctx, event.orgId);
  return event;
}

// Same as getEventWithMembership but throws when the event is missing, for
// write paths that must fail loudly.
export async function requireEventWithMembership(
  ctx: QueryCtx | MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"events">> {
  const event = await getEventWithMembership(ctx, eventId);
  if (!event) throw new ConvexError("Event not found");
  return event;
}

export async function requireEventEditable(
  ctx: MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"events">> {
  const event = await ctx.db.get(eventId);
  if (!event) throw new ConvexError("Event not found");
  const membership = await requireMembership(ctx, event.orgId);
  const isOwner = membership.role === "owner";
  const isDraft = event.status === "draft";
  if (!isOwner && !isDraft) throw new ConvexError("Members can only edit draft events");
  return event;
}

import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { requireMembership } from "./auth";

/**
 * Owners can edit any event; members can edit draft events only.
 * Returns the event so callers can avoid a second fetch.
 */
export async function requireEventEditable(
  ctx: MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"events">> {
  const event = await ctx.db.get(eventId);
  if (!event) throw new ConvexError("Event not found");
  const membership = await requireMembership(ctx, event.orgId);
  if (membership.role !== "owner" && event.status !== "draft")
    throw new ConvexError("Members can only edit draft events");
  return event;
}

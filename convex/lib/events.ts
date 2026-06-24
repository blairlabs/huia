import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { requireMembership } from "./auth";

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

import { ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { requireMembership } from "@/convex/lib/auth";

export type EventStatus = Doc<"events">["status"];

export const PUBLIC_EVENT_STATUSES = [
  "waitlist",
  "accepting",
  "closed",
  "published",
] as const satisfies readonly EventStatus[];

const publicStatuses = new Set<EventStatus>(PUBLIC_EVENT_STATUSES);

const allowedStatusTransitions: Record<EventStatus, EventStatus[]> = {
  draft: ["waitlist", "accepting"],
  waitlist: ["accepting"],
  accepting: ["closed"],
  closed: ["accepting"],
  published: ["closed"],
};

export function isPublicEvent(status: EventStatus): boolean {
  return publicStatuses.has(status);
}

export function isAcceptingRegistrations(status: EventStatus, registrationOpen?: boolean): boolean {
  if (status === "accepting") return true;
  // Legacy `published` docs still carry `registrationOpen`. New writes omit it.
  if (status === "published") return registrationOpen !== false;
  return false;
}

export function isWaitlistEvent(status: EventStatus): boolean {
  return status === "waitlist";
}

export async function getPublicEventBySlugs(
  ctx: QueryCtx | MutationCtx,
  orgSlug: string,
  eventSlug: string,
): Promise<{ org: Doc<"organizations">; event: Doc<"events"> } | null> {
  const org = await ctx.db
    .query("organizations")
    .withIndex("by_slug", (q) => q.eq("slug", orgSlug))
    .unique();
  if (!org) return null;
  const event = await ctx.db
    .query("events")
    .withIndex("by_org_and_slug", (q) => q.eq("orgId", org._id).eq("slug", eventSlug))
    .unique();
  if (!event || !isPublicEvent(event.status)) return null;
  return { org, event };
}

export async function requirePublicEventBySlugs(
  ctx: QueryCtx | MutationCtx,
  orgSlug: string,
  eventSlug: string,
): Promise<{ org: Doc<"organizations">; event: Doc<"events"> }> {
  const found = await getPublicEventBySlugs(ctx, orgSlug, eventSlug);
  if (!found) throw new ConvexError("Event not found");
  return found;
}

export function assertValidStatusTransition(from: EventStatus, to: EventStatus): void {
  if (from === to) return;
  if (!allowedStatusTransitions[from].includes(to)) {
    throw new ConvexError(`Cannot change event status from ${from} to ${to}`);
  }
}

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

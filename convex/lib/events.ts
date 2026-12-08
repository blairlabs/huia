import { ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import type { MemberContext } from "@/convex/lib/auth";
import {
  deriveEventLifecycle,
  isPublicEventStatus,
  type EventLifecycle,
} from "@/shared/event-status";

type MemberDbCtx = (QueryCtx | MutationCtx) & Pick<MemberContext, "org" | "can">;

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

export function assertOrgOwnership(
  ctx: { org: Pick<Doc<"organizations">, "_id"> },
  orgId: Id<"organizations">,
): void {
  if (orgId !== ctx.org._id) {
    throw new ConvexError("You do not have access to this organisation");
  }
}

export function draftHiddenFromMember(
  ctx: Pick<MemberContext, "can">,
  event: Pick<Doc<"events">, "status">,
): boolean {
  return event.status === "draft" && !ctx.can("events:read-drafts");
}

export async function getEventWithMembership(
  ctx: MemberDbCtx,
  eventId: Id<"events">,
): Promise<Doc<"events"> | null> {
  const event = await ctx.db.get("events", eventId);

  if (!event) return null;
  assertOrgOwnership(ctx, event.orgId);

  return draftHiddenFromMember(ctx, event) ? null : event;
}

export async function requireEventWithMembership(
  ctx: MemberDbCtx,
  eventId: Id<"events">,
): Promise<Doc<"events">> {
  const event = await getEventWithMembership(ctx, eventId);

  if (!event) throw new ConvexError("Event not found");

  return event;
}

export function eventCountsAfterDeletes(
  event: Doc<"events">,
  deleted: {
    registrations: number;
    checkedIn: number;
    releasedRegistrations?: number;
    sessionCheckIns?: ReadonlyMap<string, number>;
  },
) {
  const checkInSessions = deleted.sessionCheckIns?.size
    ? event.checkInSessions.map((session) => {
        const removed = deleted.sessionCheckIns?.get(session.id) ?? 0;

        return removed > 0
          ? { ...session, checkedInCount: Math.max(0, session.checkedInCount - removed) }
          : session;
      })
    : event.checkInSessions;

  return {
    registeredCount: Math.max(0, event.registeredCount - deleted.registrations),
    releasedRegistrationCount: Math.max(
      0,
      (event.releasedRegistrationCount ?? 0) - (deleted.releasedRegistrations ?? 0),
    ),
    checkedInCount: Math.max(0, event.checkedInCount - deleted.checkedIn),
    checkInSessions,
    updatedAt: Date.now(),
  };
}

export async function requireEventEditable(
  ctx: MutationCtx & Pick<MemberContext, "org" | "can">,
  eventId: Id<"events">,
): Promise<Doc<"events">> {
  return await requireEventWithMembership(ctx, eventId);
}

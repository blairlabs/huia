import { ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import type { MemberContext } from "@/convex/lib/auth";
import { deriveEventLifecycle, isPublicEventStatus } from "@/shared/event-status";
import type { EventLifecycle } from "@/shared/event-status";

type MemberDbCtx = (QueryCtx | MutationCtx) & Pick<MemberContext, "org" | "can">;

/** Looks up a non-Draft Event by slug along with its Organisation, returning `null` if missing or pending deletion. */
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

/** Loads a non-Draft Event and its Organisation by slug, failing if missing or pending deletion. */
export async function requirePublicEventBySlug(
  ctx: QueryCtx | MutationCtx,
  eventSlug: string,
): Promise<{ org: Doc<"organizations">; event: Doc<"events"> }> {
  const found = await getPublicEventBySlug(ctx, eventSlug);

  if (!found) throw new ConvexError("Event not found. Check the event link.");

  return found;
}

/** Validates that an Event's `isPublic` flag and `previewToken` match its lifecycle status and returns the derived lifecycle state. */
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

/** Verifies that `orgId` matches the caller's Organisation. */
export function assertOrgOwnership(
  ctx: { org: Pick<Doc<"organizations">, "_id"> },
  orgId: Id<"organizations">,
): void {
  if (orgId !== ctx.org._id) {
    throw new ConvexError("You do not have access to this organisation");
  }
}

/** Loads an Event within the member's Organisation, returning `null` if missing or if it is a Draft without `events:read-drafts` permission. */
export async function getEventWithMembership(
  ctx: MemberDbCtx,
  eventId: Id<"events">,
): Promise<Doc<"events"> | null> {
  const event = await ctx.db.get("events", eventId);

  if (!event) return null;
  assertOrgOwnership(ctx, event.orgId);

  if (event.status === "draft" && !ctx.can("events:read-drafts")) return null;

  return event;
}

/** Loads an Event visible to the caller's Membership within the Organisation, failing when absent or inaccessible. */
export async function requireEventWithMembership(
  ctx: MemberDbCtx,
  eventId: Id<"events">,
): Promise<Doc<"events">> {
  const event = await getEventWithMembership(ctx, eventId);

  if (!event) throw new ConvexError("Event not found. Choose an event from the events list.");

  return event;
}

/** Computes clamped Event registration and Check-in counters plus updated `checkInSessions` after bulk deletions. */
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

/** Loads an Event visible to the caller's Membership within a mutation; does not check `events:manage`. */
export async function requireEventEditable(
  ctx: MutationCtx & Pick<MemberContext, "org" | "can">,
  eventId: Id<"events">,
): Promise<Doc<"events">> {
  return await requireEventWithMembership(ctx, eventId);
}

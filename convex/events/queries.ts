import { v } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { QueryCtx } from "@/convex/_generated/server";
import { memberQuery, publicQuery } from "@/convex/lib/functions";
import {
  assertOrgOwnership,
  getEventWithMembership,
  getPublicEventBySlug,
} from "@/convex/lib/events";
import { deriveEventLifecycle } from "@/shared/event-status";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "@/shared/capped-list";
import { imageStoragePreview } from "@/convex/lib/images";
import { LIST_LIMIT } from "@/shared/limits";
import { spotsRemaining } from "@/shared/seats";
import { countOwnSeatHolds } from "@/shared/checkout-attempt";
import { listActiveParticipantFields } from "@/convex/lib/participantFields";
import { OVERVIEW_WORKING_SET_LIMIT, selectOverviewWorkingSet } from "@/convex/lib/orgOverview";
import { todayInTimeZone } from "@/shared/time-zone";
import { toPublicOrg } from "@/convex/organizations";

async function eventImagePreview(
  ctx: QueryCtx,
  storageId: Id<"_storage"> | undefined,
  alt: string,
) {
  const image = await imageStoragePreview(ctx, storageId, alt, "Event image");

  return { imageUrl: image.url, imagePreview: image.preview };
}

export const listForOrg = memberQuery({
  permission: "events:read",
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    assertOrgOwnership(ctx, orgId);

    if (ctx.can("events:read-drafts")) {
      return toCappedList(
        await ctx.db
          .query("events")
          .withIndex("by_org", (q) => q.eq("orgId", orgId))
          .order("desc")
          .take(CAPPED_LIST_READ_LIMIT),
      );
    }

    const list = toCappedList(
      await ctx.db
        .query("events")
        .withIndex("by_org_is_public_last_day_sort", (q) =>
          q.eq("orgId", orgId).eq("isPublic", true),
        )
        .order("desc")
        .take(CAPPED_LIST_READ_LIMIT),
    );

    return { ...list, rows: list.rows.map(withoutPreviewToken) };
  },
});

export const workingSetForOrg = memberQuery({
  permission: "events:read",
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    assertOrgOwnership(ctx, orgId);

    const org = await ctx.db.get("organizations", orgId);

    if (!org) return { events: [], hasEvents: false };

    const now = Date.now();
    const today = todayInTimeZone(org.timeZone, now);
    const canReadDrafts = ctx.can("events:read-drafts");

    const [notEnded, drafts] = await Promise.all([
      ctx.db
        .query("events")
        .withIndex("by_org_is_public_last_day_sort", (q) =>
          q.eq("orgId", orgId).eq("isPublic", true).gte("lastDaySort", today),
        )
        .take(LIST_LIMIT),
      canReadDrafts
        ? ctx.db
            .query("events")
            .withIndex("by_org_and_status_and_updated_at", (q) =>
              q.eq("orgId", orgId).eq("status", "draft"),
            )
            .order("desc")
            .take(OVERVIEW_WORKING_SET_LIMIT)
        : Promise.resolve([]),
    ]);

    const events = selectOverviewWorkingSet([...notEnded, ...drafts], now).map((event) => ({
      _id: event._id,
      name: event.name,
      status: event.status,
      startDate: event.startDate,
      endDate: event.endDate,
      startTime: event.startTime,
      endTime: event.endTime,
      capacity: event.capacity,
      registeredCount: event.registeredCount,
      waitlistCount: event.waitlistCount,
      heldCount: event.heldCount,
    }));

    const hasEvents =
      events.length > 0 ||
      (canReadDrafts
        ? (await ctx.db
            .query("events")
            .withIndex("by_org", (q) => q.eq("orgId", orgId))
            .first()) !== null
        : (await ctx.db
            .query("events")
            .withIndex("by_org_is_public_last_day_sort", (q) =>
              q.eq("orgId", orgId).eq("isPublic", true),
            )
            .first()) !== null);

    return { events, hasEvents };
  },
});

export const getById = memberQuery({
  permission: "events:read",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return null;

    const visibleEvent = ctx.can("events:read-drafts") ? event : withoutPreviewToken(event);

    return {
      ...visibleEvent,
      ...(await eventImagePreview(ctx, event.bannerStorageId, event.name)),
    };
  },
});

function withoutPreviewToken(event: Doc<"events">) {
  const publicEvent = { ...event };

  delete publicEvent.previewToken;

  return publicEvent;
}

function toPublicEvent(event: Doc<"events">) {
  const {
    previewToken: _preview,
    checkInSessions: _sessions,
    activeCheckInSessionId: _active,
    ...rest
  } = event;

  return rest;
}

async function publicEventPayload(
  ctx: QueryCtx,
  {
    org,
    event,
    submissionKey,
  }: { org: Doc<"organizations">; event: Doc<"events">; submissionKey?: string },
) {
  const fields = (await listActiveParticipantFields(ctx, event._id)).filter(
    (field) => field.filledBy !== "admin",
  );

  const remaining = spotsRemaining(event);
  const ownSeatHolds = await countOwnSeatHolds(ctx, event._id, submissionKey);

  return {
    event: {
      ...toPublicEvent(event),
      spotsRemaining: remaining === null ? null : remaining + ownSeatHolds,
      imageUrl: event.bannerStorageId ? await ctx.storage.getUrl(event.bannerStorageId) : null,
    },
    org: await toPublicOrg(ctx, org),
    fields,
  };
}

export const getPublic = publicQuery({
  args: { eventSlug: v.string(), submissionKey: v.optional(v.string()) },
  handler: async (ctx, { eventSlug, submissionKey }) => {
    const found = await getPublicEventBySlug(ctx, eventSlug);

    if (!found) return null;

    return await publicEventPayload(ctx, { ...found, submissionKey });
  },
});

export const getPreview = publicQuery({
  args: { eventSlug: v.string(), token: v.string() },
  handler: async (ctx, { eventSlug, token }) => {
    const event = await ctx.db
      .query("events")
      .withIndex("by_preview_token", (q) => q.eq("previewToken", token))
      .unique();

    if (!event || event.slug !== eventSlug) return null;

    if (!deriveEventLifecycle(event.status).previewLinkAvailable) return null;

    const org = await ctx.db.get("organizations", event.orgId);

    if (!org) return null;

    return await publicEventPayload(ctx, { org, event });
  },
});

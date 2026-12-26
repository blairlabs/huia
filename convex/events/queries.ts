import { paginationOptsValidator } from "convex/server";
import { readSpotsRemaining, withRegistrationCounts } from "@/convex/lib/registrationCounts";
import type { EventWithRegistrationCounts } from "@/convex/lib/registrationCounts";
import { v } from "convex/values";
import { paginator } from "convex-helpers/server/pagination";
import { zodToConvex } from "convex-helpers/server/zod4";
import type { Doc } from "@/convex/_generated/dataModel";
import type { QueryCtx } from "@/convex/_generated/server";
import { memberQuery, publicQuery } from "@/convex/lib/functions";
import { getEventWithMembership, getPublicEventBySlug } from "@/convex/lib/events";
import { readCheckInCounts, withoutStoredCheckInCounts } from "@/convex/lib/checkInCounts";
import { assertTablePageSize, emptyPage, paginateToExactEnd } from "@/convex/lib/tablePages";
import schema from "@/convex/schema";
import { eventStatus } from "@/convex/tables/events";
import { deriveEventLifecycle } from "@/shared/event-status";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "@/shared/capped-list";
import { imageStoragePreview } from "@/convex/lib/images";
import { publicEventImage } from "@/convex/lib/eventImages";
import { LIST_LIMIT } from "@/shared/limits";
import { countOwnSeatHolds } from "@/shared/checkout-attempt";
import { listActiveParticipantFields } from "@/convex/lib/participantFields";
import { activeParticipantFieldOptions } from "@/shared/participant-fields";
import { OVERVIEW_WORKING_SET_LIMIT, selectOverviewWorkingSet } from "@/convex/lib/orgOverview";
import { sortOrderSchema } from "@/shared/table-page";
import { todayInTimeZone } from "@/shared/time-zone";
import { toPublicOrg } from "@/convex/organizations";

/** Lists up to the capped read limit of Events for the member's Organisation, excluding Drafts and `previewToken` unless `events:read-drafts` is granted, and without the Check-in counts the Event document stored before `eventCheckInCounts`. */
export const listForOrg = memberQuery({
  permission: "events:read",
  args: {},
  handler: async (ctx) => {
    const orgId = ctx.org._id;

    const canReadDrafts = ctx.can("events:read-drafts");

    const list = toCappedList(
      await (canReadDrafts
        ? ctx.db
            .query("events")
            .withIndex("by_org", (q) => q.eq("orgId", orgId))
            .order("desc")
            .take(CAPPED_LIST_READ_LIMIT)
        : ctx.db
            .query("events")
            .withIndex("by_org_is_public_last_day_sort", (q) =>
              q.eq("orgId", orgId).eq("isPublic", true),
            )
            .order("desc")
            .take(CAPPED_LIST_READ_LIMIT)),
    );

    const counted = (await withEachRegistrationCounts(ctx, list.rows)).map(
      withoutStoredCheckInCounts,
    );

    return { ...list, rows: canReadDrafts ? counted : counted.map(withoutPreviewToken) };
  },
});

/** Returns a paginated page of Organisation Events optionally filtered by status, each with its Check-in count (at most `CHECK_IN_COUNT_SHARDS` rows per Event), returning an empty page if Drafts are requested without `events:read-drafts`. */
export const listPage = memberQuery({
  permission: "events:read",
  args: {
    status: v.optional(eventStatus),
    order: zodToConvex(sortOrderSchema),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { status, order, paginationOpts }) => {
    assertTablePageSize(paginationOpts);

    const orgId = ctx.org._id;
    const canReadDrafts = ctx.can("events:read-drafts");

    if (status === "draft" && !canReadDrafts) {
      return emptyPage<never>();
    }

    const result = await paginateToExactEnd((opts) => {
      const events = paginator(ctx.db, schema).query("events");

      if (status !== undefined) {
        return events
          .withIndex("by_org_and_status_and_updated_at", (q) =>
            q.eq("orgId", orgId).eq("status", status),
          )
          .order(order)
          .paginate(opts);
      }

      if (canReadDrafts) {
        return events
          .withIndex("by_org", (q) => q.eq("orgId", orgId))
          .order(order)
          .paginate(opts);
      }

      return events
        .withIndex("by_org_is_public_last_day_sort", (q) =>
          q.eq("orgId", orgId).eq("isPublic", true),
        )
        .order(order)
        .paginate(opts);
    }, paginationOpts);

    const page = await Promise.all(
      result.page.map(async (event) => {
        const [counted, { checkedInCount }] = await Promise.all([
          withRegistrationCounts(ctx, event),
          readCheckInCounts(ctx, event._id),
        ]);

        const countless = withoutStoredCheckInCounts(counted);
        const visible = canReadDrafts ? countless : withoutPreviewToken(countless);

        return { ...visible, checkedInCount };
      }),
    );

    return { ...result, page };
  },
});

/** Returns the prioritised overview working set of current, upcoming, and (with `events:read-drafts`) recent Draft Events for the member's Organisation and whether any visible Events exist. */
export const workingSetForOrg = memberQuery({
  permission: "events:read",
  args: {},
  handler: async (ctx) => {
    const org = ctx.org;
    const orgId = org._id;

    const today = todayInTimeZone(org.timeZone);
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

    const selected = await withEachRegistrationCounts(
      ctx,
      selectOverviewWorkingSet([...notEnded, ...drafts], today),
    );

    const events = selected.map((event) => ({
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

/** Returns an Organisation Event with banner preview metadata, or `null` when missing or a Draft invisible to the member, stripping `previewToken` without `events:read-drafts`. Check-in counts come from `checkInCounts`. */
export const getById = memberQuery({
  permission: "events:read",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return null;

    const countless = withoutStoredCheckInCounts(await withRegistrationCounts(ctx, event));
    const visibleEvent = ctx.can("events:read-drafts") ? countless : withoutPreviewToken(countless);
    const image = await imageStoragePreview(ctx, event.bannerStorageId, event.name, "Event image");

    return { ...visibleEvent, imageUrl: image.url, imagePreview: image.preview };
  },
});

/**
 * Returns an Event's unique Check-in count and each Check-in session's count, or `null` when missing or a Draft invisible to the member.
 * Kept apart from `getById` so a Check-in re-runs only the pages that show counts, not every page that reads the Event.
 */
export const checkInCounts = memberQuery({
  permission: "events:read",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    if (!event) return null;

    return await readCheckInCounts(ctx, event._id);
  },
});

/** Read each Event's Registration counts; one `eventRegistrationCounts` row per Event. */
async function withEachRegistrationCounts(
  ctx: QueryCtx,
  events: ReadonlyArray<Doc<"events">>,
): Promise<EventWithRegistrationCounts[]> {
  return await Promise.all(events.map((event) => withRegistrationCounts(ctx, event)));
}

function withoutPreviewToken<T extends Pick<Doc<"events">, "previewToken">>(event: T): T {
  const publicEvent = { ...event };

  delete publicEvent.previewToken;

  return publicEvent;
}

function toPublicEvent(event: Doc<"events">) {
  const {
    previewToken: _preview,
    checkedInCount: _legacyCheckedInCount,
    registeredCount: _legacyRegisteredCount,
    heldCount: _legacyHeldCount,
    releasedRegistrationCount: _legacyReleasedCount,
    checkInSessions: _sessions,
    activeCheckInSessionId: _active,
    ...rest
  } = event;

  return rest;
}

function toPublicField(field: Doc<"participantFields">) {
  return {
    _id: field._id,
    label: field.label,
    type: field.type,
    required: field.required,
    options: activeParticipantFieldOptions(field.options).map(({ id, label }) => ({ id, label })),
  };
}

async function publicEventPayload(
  ctx: QueryCtx,
  {
    org,
    event,
    submissionKey,
  }: { org: Doc<"organizations">; event: Doc<"events">; submissionKey?: string },
) {
  const fields = (await listActiveParticipantFields(ctx, event._id))
    .filter((field) => field.filledBy !== "admin")
    .map(toPublicField);

  const [remaining, ownSeatHolds] = await Promise.all([
    readSpotsRemaining(ctx, event),
    countOwnSeatHolds(ctx, event._id, submissionKey),
  ]);

  return {
    event: {
      ...toPublicEvent(event),
      spotsRemaining: remaining === null ? null : remaining + ownSeatHolds,
      ...(await publicEventImage(ctx, event)),
    },
    org: await toPublicOrg(ctx, org),
    fields,
  };
}

/** Returns the public Event payload, non-admin Participant Fields, public Organisation branding, and `spotsRemaining` including the caller's Seat holds, or `null` when unavailable. */
export const getPublic = publicQuery({
  args: { eventSlug: v.string(), submissionKey: v.optional(v.string()) },
  handler: async (ctx, { eventSlug, submissionKey }) => {
    const found = await getPublicEventBySlug(ctx, eventSlug);

    if (!found) return null;

    return await publicEventPayload(ctx, { ...found, submissionKey });
  },
});

/** Returns the public-shape Event payload for a Draft Event matching both `eventSlug` and its preview token, or `null` when invalid or no longer Draft. */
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

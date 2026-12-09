import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internal } from "@/convex/_generated/api";
import { internalMutation, internalQuery, type MutationCtx } from "@/convex/_generated/server";
import { memberMutation, zMemberMutation } from "@/convex/lib/functions";
import { requireEventEditable, requireEventWithMembership } from "@/convex/lib/events";
import { deriveEventLifecycle, type EventStatus } from "@/shared/event-status";
import { CAPPED_LIST_READ_LIMIT } from "@/shared/capped-list";
import { LIST_LIMIT } from "@/shared/limits";
import { allowlistEndpoint, findAllowlist } from "@/convex/lib/allowlist";
import { createEventArgs, duplicateEventArgs, updateEventArgs } from "@/shared/events";
import {
  EVENT_SCHEDULE_FIELDS,
  eventLastDaySort,
  eventScheduleError,
  midnightEventSchedule,
  needsMidnightEventSchedule,
  nextEventSchedule,
  type EventScheduleEdit,
} from "@/shared/event-schedule";
import { validationError } from "@/convex/lib/zodMutations";
import { assertCoordinates } from "@/convex/lib/geo";
import { isEventFull } from "@/shared/seats";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import { notifyCapacityChange } from "@/convex/lib/capacityChange";
import { listParticipantFields } from "@/convex/lib/participantFields";
import { activeParticipantFieldOptions } from "@/shared/participant-fields";
import { isReservedSlug, normalizeSlug, uniqueSlug } from "@/convex/lib/slug";
import {
  createCheckInSessionId,
  createDefaultCheckInSessions,
  liveCheckInSessions,
} from "@/shared/check-in-sessions";
import { randomToken } from "@/shared/random-token";
import { richTextContentSchema } from "@/convex/lib/richText";
import { claimSponsorLogoStorage } from "@/convex/lib/storageReferences";

export function eventStatusFields(
  status: EventStatus,
  previewToken?: string,
): Pick<Doc<"events">, "status" | "isPublic" | "previewToken"> {
  const lifecycle = deriveEventLifecycle(status);

  return {
    status,
    isPublic: lifecycle.isPublic,
    previewToken: lifecycle.previewLinkAvailable ? (previewToken ?? randomToken()) : undefined,
  };
}

function withoutSystemFields<T extends { _id: unknown; _creationTime: number }>(
  document: T,
): Omit<T, "_id" | "_creationTime"> {
  const fields: Omit<T, "_id" | "_creationTime"> & Partial<Pick<T, "_id" | "_creationTime">> = {
    ...document,
  };

  delete fields._id;
  delete fields._creationTime;

  return fields;
}

function uniqueEventSlug(
  ctx: MutationCtx,
  base: string,
  options?: { excludeId: Id<"events">; fitLength: boolean },
): Promise<string> {
  return uniqueSlug(
    base,
    "event",
    (slug) =>
      ctx.db
        .query("events")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique(),
    options,
  );
}

type NewEventFields = Pick<Doc<"events">, "orgId" | "name"> &
  Partial<
    Pick<
      Doc<"events">,
      | "status"
      | "description"
      | "location"
      | "startDate"
      | "endDate"
      | "startTime"
      | "endTime"
      | "contactEmail"
      | "ticketPriceCents"
      | "allowMultipleRegistrationsPerEmail"
      | "capacity"
    >
  >;

export async function insertEvent(
  ctx: MutationCtx,
  {
    ticketPriceCents = 0,
    allowMultipleRegistrationsPerEmail = false,
    capacity = 0,
    status = "draft",
    ...fields
  }: NewEventFields,
): Promise<Id<"events">> {
  const now = Date.now();

  const eventId = await ctx.db.insert("events", {
    ...fields,
    ...eventStatusFields(status),
    publishedAt: status === "draft" ? undefined : now,
    ...createDefaultCheckInSessions(),
    slug: await uniqueEventSlug(ctx, fields.name),
    ticketPriceCents,
    capacity,
    allowMultipleRegistrationsPerEmail,
    allowlistOnly: false,
    registeredCount: 0,
    checkedInCount: 0,
    waitlistCount: 0,
    heldCount: 0,
    lastDaySort: eventLastDaySort(fields),
    updatedAt: now,
  });

  return eventId;
}

export const create = zMemberMutation({
  permission: "events:manage",
  audit: { action: "Created event", table: "events" },
  args: createEventArgs,
  handler: async (ctx, { name }) => await insertEvent(ctx, { orgId: ctx.org._id, name }),
});

export const duplicate = zMemberMutation({
  permission: "events:manage",
  audit: {
    action: "Duplicated event",
    table: ["events", "participantFields", "discountCodes", "badgeTemplates"],
  },
  args: duplicateEventArgs,
  handler: async (ctx, { eventId, name: trimmedName }) => {
    const source = await requireEventWithMembership(ctx, eventId);

    if (source.deletingAt !== undefined) {
      throw new ConvexError("An event being deleted can't be duplicated");
    }

    const discountCodes = await ctx.db
      .query("discountCodes")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(CAPPED_LIST_READ_LIMIT);

    if (discountCodes.length > LIST_LIMIT) {
      throw new ConvexError(
        `This event has more than ${LIST_LIMIT} discount codes and can't be duplicated`,
      );
    }

    const now = Date.now();

    const duplicatedSessions = liveCheckInSessions(source.checkInSessions).map((session) => ({
      id: createCheckInSessionId(),
      name: session.name,
      checkedInCount: 0,
    }));

    const firstSession = duplicatedSessions[0];

    if (!firstSession) throw new ConvexError("Event must have at least one check-in session");

    const checkInSessionFields = {
      checkInSessions: duplicatedSessions,
      activeCheckInSessionId: firstSession.id,
    };

    const duplicatedEventId = await ctx.db.insert("events", {
      ...withoutSystemFields(source),
      name: trimmedName,
      slug: await uniqueEventSlug(ctx, trimmedName),
      ...eventStatusFields("draft"),
      publishedAt: undefined,
      ...checkInSessionFields,
      imageUploadId: undefined,
      releasedRegistrationCount: undefined,
      deletingAt: undefined,
      registeredCount: 0,
      checkedInCount: 0,
      waitlistCount: 0,
      heldCount: 0,
      updatedAt: now,
    });

    const fields = await listParticipantFields(ctx, eventId);

    for (const field of fields) {
      await ctx.db.insert("participantFields", {
        ...withoutSystemFields(field),
        eventId: duplicatedEventId,
        options: field.options ? activeParticipantFieldOptions(field.options) : undefined,
        answerCount: 0,
        optionAnswerCounts: {},
        optionsRevision: 0,
        updatedAt: now,
      });
    }

    for (const discountCode of discountCodes) {
      await ctx.db.insert("discountCodes", {
        ...withoutSystemFields(discountCode),
        eventId: duplicatedEventId,
        usedCount: 0,
        updatedAt: now,
      });
    }

    const template = await ctx.db
      .query("badgeTemplates")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();

    if (template) {
      const duplicatedTemplateId = await ctx.db.insert("badgeTemplates", {
        ...withoutSystemFields(template),
        eventId: duplicatedEventId,
        updatedAt: now,
      });

      await Promise.all(
        template.sponsorLogos.flatMap((logo) => [
          claimSponsorLogoStorage(ctx, {
            orgId: source.orgId,
            eventId,
            templateId: template._id,
            storageId: logo.storageId,
          }),
          claimSponsorLogoStorage(ctx, {
            orgId: source.orgId,
            eventId: duplicatedEventId,
            templateId: duplicatedTemplateId,
            storageId: logo.storageId,
          }),
        ]),
      );
    }

    return duplicatedEventId;
  },
});

export const update = zMemberMutation({
  permission: "events:manage",
  audit: { action: "Edited event", table: "events" },
  args: updateEventArgs.extend({ description: richTextContentSchema.optional() }),
  handler: async (
    ctx,
    {
      eventId,
      name,
      description,
      slug,
      location,
      latitude,
      longitude,
      startDate,
      endDate,
      startTime,
      endTime,
      contactEmail,
      ticketPriceCents,
      allowMultipleRegistrationsPerEmail,
      allowlistOnly,
      capacity,
      waitlistConfirmationText,
    },
  ) => {
    const event = await requireEventEditable(ctx, eventId);

    const patch: Partial<Doc<"events">> = { updatedAt: Date.now() };

    if (name !== undefined) patch.name = name;

    if (description !== undefined) {
      patch.description = description;
    }

    if (allowMultipleRegistrationsPerEmail !== undefined) {
      patch.allowMultipleRegistrationsPerEmail = allowMultipleRegistrationsPerEmail;
    }

    if (allowlistOnly === true && !allowlistEndpoint(await findAllowlist(ctx, event.orgId))) {
      throw validationError(
        ["allowlistOnly"],
        "Save the allowlist URL and secret in Settings before turning this on",
      );
    }

    if (allowlistOnly !== undefined) patch.allowlistOnly = allowlistOnly;

    if (contactEmail !== undefined) patch.contactEmail = contactEmail || undefined;

    const scheduleEdit: EventScheduleEdit = { startDate, endDate, startTime, endTime };

    const editedScheduleField = EVENT_SCHEDULE_FIELDS.findLast(
      (field) => scheduleEdit[field] !== undefined,
    );

    if (editedScheduleField) {
      const schedule = nextEventSchedule(event, scheduleEdit);
      const scheduleError = eventScheduleError(schedule, editedScheduleField);

      if (scheduleError) throw validationError([scheduleError.path], scheduleError.message);

      Object.assign(patch, schedule);
      patch.lastDaySort = eventLastDaySort(schedule);
    }

    const clearsLocation = location === null || location === "";

    if (clearsLocation) {
      if (
        (latitude !== undefined && latitude !== null) ||
        (longitude !== undefined && longitude !== null)
      ) {
        throw new ConvexError("Add a location name for the map pin");
      }

      patch.location = undefined;
      patch.latitude = undefined;
      patch.longitude = undefined;
    } else if (location !== undefined) {
      patch.location = location;

      if (location !== event.location) {
        patch.latitude = undefined;
        patch.longitude = undefined;
      }
    }

    if (latitude !== undefined || longitude !== undefined) {
      const nextLatitude = latitude ?? undefined;
      const nextLongitude = longitude ?? undefined;

      if (!clearsLocation) {
        if ((nextLatitude === undefined) !== (nextLongitude === undefined)) {
          throw new ConvexError("A map pin needs both a latitude and a longitude");
        }

        if (nextLatitude !== undefined && nextLongitude !== undefined) {
          assertCoordinates(nextLatitude, nextLongitude);
          patch.latitude = nextLatitude;
          patch.longitude = nextLongitude;
        } else {
          patch.latitude = undefined;
          patch.longitude = undefined;
        }
      }
    }

    const nextLocation = location === undefined ? event.location : patch.location;
    const nextLatitude = "latitude" in patch ? patch.latitude : event.latitude;
    const nextLongitude = "longitude" in patch ? patch.longitude : event.longitude;

    if (
      nextLatitude !== undefined &&
      nextLongitude !== undefined &&
      (nextLocation === undefined || nextLocation.trim() === "")
    ) {
      throw new ConvexError("Add a location name for the map pin");
    }

    if (slug !== undefined && slug !== event.slug) {
      const candidate = normalizeSlug(slug, "event");
      const available = await uniqueEventSlug(ctx, slug, { excludeId: eventId, fitLength: true });

      if (available !== candidate) {
        throw new ConvexError(
          isReservedSlug(candidate)
            ? `${candidate} is reserved; ${available} is free`
            : `${candidate} is taken by another Event; ${available} is free`,
        );
      }

      patch.slug = candidate;
    }

    if (waitlistConfirmationText !== undefined) {
      patch.waitlistConfirmationText = waitlistConfirmationText || undefined;
    }

    if (ticketPriceCents !== undefined) patch.ticketPriceCents = ticketPriceCents;

    if (capacity !== undefined) {
      const next = capacity;
      const committed = event.registeredCount + event.heldCount;

      if (next > 0 && next < committed) {
        throw new ConvexError(
          `Capacity can't be lower than the ${committed} people already registered or checking out`,
        );
      }

      patch.capacity = next;
    }

    const wasFull = isEventFull(event);

    await ctx.db.patch("events", eventId, patch);

    const updated = await ctx.db.get("events", eventId);

    if (!updated) return;

    const meaningfulChange = Object.keys(patch).some((key) => key !== "updatedAt");

    if (meaningfulChange) {
      await scheduleEventNotification(ctx, {
        orgId: updated.orgId,
        kind: "event.updated",
        event: updated,
        url: eventDashboardUrl(eventId, "settings"),
      });
    }

    await notifyCapacityChange(ctx, updated, wasFull);
  },
});

export const regeneratePreviewToken = memberMutation({
  permission: "events:manage",
  audit: { action: "Regenerated event preview link", table: "events" },
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await requireEventEditable(ctx, eventId);

    if (!deriveEventLifecycle(event.status).previewLinkAvailable) {
      throw new ConvexError("Preview links are only available for draft events");
    }

    const previewToken = randomToken();

    await ctx.db.patch("events", eventId, { previewToken, updatedAt: Date.now() });

    return previewToken;
  },
});

const MIDNIGHT_SCHEDULE_BATCH_SIZE = 100;

const MIDNIGHT_SCHEDULE_COUNT_PAGE_SIZE = 1000;

const midnightScheduleTotals = v.object({ scanned: v.number(), fixed: v.number() });

export const countNonMidnightScheduleDates = internalQuery({
  args: { cursor: v.optional(v.string()) },
  returns: v.object({
    needsFixing: v.number(),
    scanned: v.number(),
    continueCursor: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query("events")
      .paginate({ numItems: MIDNIGHT_SCHEDULE_COUNT_PAGE_SIZE, cursor: cursor ?? null });

    return {
      needsFixing: page.page.filter((event) => needsMidnightEventSchedule(event)).length,
      scanned: page.page.length,
      continueCursor: page.isDone ? null : page.continueCursor,
    };
  },
});

export const normalizeMidnightScheduleDates = internalMutation({
  args: {
    cursor: v.optional(v.string()),
    scanned: v.optional(v.number()),
    fixed: v.optional(v.number()),
  },
  returns: midnightScheduleTotals,
  handler: async (ctx, { cursor, scanned = 0, fixed = 0 }) => {
    const page = await ctx.db
      .query("events")
      .paginate({ numItems: MIDNIGHT_SCHEDULE_BATCH_SIZE, cursor: cursor ?? null });

    let fixedInBatch = 0;

    for (const event of page.page) {
      if (!needsMidnightEventSchedule(event)) continue;
      const schedule = midnightEventSchedule(event);

      await ctx.db.patch("events", event._id, {
        ...schedule,
        lastDaySort: eventLastDaySort(schedule),
      });

      fixedInBatch += 1;
    }

    const totals = { scanned: scanned + page.page.length, fixed: fixed + fixedInBatch };

    if (page.isDone) {
      console.log("normalizeMidnightScheduleDates done", totals);
    } else {
      await ctx.scheduler.runAfter(0, internal.events.edit.normalizeMidnightScheduleDates, {
        cursor: page.continueCursor,
        ...totals,
      });
    }

    return totals;
  },
});

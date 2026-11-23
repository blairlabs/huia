import { applyCheckoutEvent } from "@/convex/checkouts/transitions";
import { v, ConvexError } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { internalMutation } from "@/convex/_generated/server";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { memberMutation, memberQuery, publicQuery, zMemberMutation } from "@/convex/lib/functions";
import {
  assertEventLifecycle,
  assertOrgOwnership,
  getEventWithMembership,
  getPublicEventBySlug,
  requireEventEditable,
  requireEventWithMembership,
} from "@/convex/lib/events";
import {
  deriveEventLifecycle,
  eventStatusTransition,
  type EventStatus,
} from "@/shared/event-status";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "@/shared/capped-list";
import { imageStoragePreview, validateImageStorage } from "@/convex/lib/images";
import { LIST_LIMIT, EVENT_IMAGE_MAX_BYTES } from "@/shared/limits";
import { allowlistEndpoint, findAllowlist } from "@/convex/lib/allowlist";
import { createEventArgs, duplicateEventArgs, updateEventArgs } from "@/shared/events";
import {
  eventLastDaySort,
  eventScheduleError,
  nextEventSchedule,
  type EventScheduleEdit,
  type EventScheduleField,
} from "@/shared/event-schedule";
import { validationError } from "@/convex/lib/zodMutations";
import { assertCoordinates } from "@/convex/lib/geo";
import { isEventFull, spotsRemaining } from "@/shared/seats";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import { notifyCapacityChange } from "@/convex/lib/capacityChange";
import { queueWaitlistEmails } from "@/convex/lib/waitlistEmails";
import { countOwnSeatHolds } from "@/shared/checkout-attempt";
import { listActiveParticipantFields, listParticipantFields } from "@/convex/lib/participantFields";
import { cancelEmail, isEmailAlreadySentError } from "@/convex/lib/resend";
import { OVERVIEW_WORKING_SET_LIMIT, selectOverviewWorkingSet } from "@/convex/lib/orgOverview";
import { todayInTimeZone } from "@/shared/time-zone";
import { countRegistrationDays } from "@/convex/lib/registrationDays";
import { uniqueSlug } from "@/convex/lib/slug";
import { randomToken } from "@/shared/random-token";
import { pendingUploadExpiresAt } from "@/convex/uploads";
import { toPublicOrg } from "@/convex/organizations";
import { richTextContentSchema } from "@/convex/lib/richText";
import { eventStatus } from "@/convex/tables/events";
import { claimSponsorLogoStorage, isStorageInUse } from "@/convex/lib/storageReferences";

const SCHEDULE_FIELDS: EventScheduleField[] = ["startDate", "endDate", "startTime", "endTime"];

function eventStatusFields(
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

async function eventImagePreview(
  ctx: QueryCtx,
  storageId: Id<"_storage"> | undefined,
  alt: string,
) {
  const image = await imageStoragePreview(ctx, storageId, alt, "Event image");

  return { imageUrl: image.url, imagePreview: image.preview };
}

function uniqueEventSlug(
  ctx: MutationCtx,
  base: string,
  excludeId?: Id<"events">,
): Promise<string> {
  return uniqueSlug(
    base,
    "event",
    (slug) =>
      ctx.db
        .query("events")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .unique(),
    excludeId,
  );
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
      ...withoutPreviewToken(event),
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
  const eventId = await ctx.db.insert("events", {
    ...fields,
    ...eventStatusFields(status),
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
    updatedAt: Date.now(),
  });

  return eventId;
}

export const create = zMemberMutation({
  permission: "events:manage",
  args: createEventArgs,
  handler: async (ctx, { name }) => await insertEvent(ctx, { orgId: ctx.org._id, name }),
});

export const duplicate = zMemberMutation({
  permission: "events:manage",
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

    const duplicatedEventId = await ctx.db.insert("events", {
      ...withoutSystemFields(source),
      name: trimmedName,
      slug: await uniqueEventSlug(ctx, trimmedName),
      ...eventStatusFields("draft"),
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
        answerCount: 0,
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

    const editedScheduleField = SCHEDULE_FIELDS.findLast(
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

    if (slug !== undefined) {
      patch.slug = await uniqueEventSlug(ctx, slug, eventId);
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

export const generateImageUploadUrl = memberMutation({
  permission: "events:manage",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await requireEventEditable(ctx, eventId);
    let uploadId = event.imageUploadId;
    let existing = uploadId ? await ctx.db.get("eventImageUploads", uploadId) : null;
    const validExisting = existing?.eventId === eventId && existing.orgId === event.orgId;

    if (!validExisting) {
      const uploads = await ctx.db
        .query("eventImageUploads")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .take(LIST_LIMIT);

      existing = uploads.find((upload) => upload.orgId === event.orgId) ?? null;
      await Promise.all(
        uploads
          .filter((upload) => upload._id !== existing?._id)
          .map(async (upload) => {
            if (upload.pendingStorageId) {
              await ctx.storage.delete(upload.pendingStorageId);
            }

            await ctx.db.delete("eventImageUploads", upload._id);
          }),
      );
    }

    if (existing?.pendingStorageId) {
      await ctx.storage.delete(existing.pendingStorageId);
    }

    const now = Date.now();

    if (existing) {
      await ctx.db.patch("eventImageUploads", existing._id, {
        pendingStorageId: undefined,
        pendingExpiresAt: pendingUploadExpiresAt(now),
        updatedAt: now,
      });
      uploadId = existing._id;
    } else {
      uploadId = await ctx.db.insert("eventImageUploads", {
        orgId: event.orgId,
        eventId,
        pendingExpiresAt: pendingUploadExpiresAt(now),
        updatedAt: now,
      });
    }

    await ctx.db.patch("events", eventId, { imageUploadId: uploadId, updatedAt: now });

    return { uploadUrl: await ctx.storage.generateUploadUrl(), uploadId };
  },
});

export const registerImageStorage = memberMutation({
  permission: "events:manage",
  args: {
    eventId: v.id("events"),
    uploadId: v.id("eventImageUploads"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { eventId, uploadId, storageId }) => {
    const event = await requireEventEditable(ctx, eventId);
    const upload = await ctx.db.get("eventImageUploads", uploadId);

    if (
      !upload ||
      upload.eventId !== eventId ||
      upload.orgId !== event.orgId ||
      event.imageUploadId !== uploadId
    ) {
      throw new ConvexError("Event image upload is not valid for this event");
    }

    if (await isReferencedBanner(ctx, storageId)) {
      throw new ConvexError("Event image upload is not valid for this event");
    }

    if (upload.pendingStorageId && upload.pendingStorageId !== storageId) {
      await ctx.storage.delete(upload.pendingStorageId);
    }

    const now = Date.now();
    await ctx.db.patch("eventImageUploads", uploadId, {
      pendingStorageId: storageId,
      pendingExpiresAt: pendingUploadExpiresAt(now),
      updatedAt: now,
    });
  },
});

async function isReferencedBanner(ctx: MutationCtx, storageId: Id<"_storage">): Promise<boolean> {
  const referencing = await ctx.db
    .query("events")
    .withIndex("by_banner_storage", (q) => q.eq("bannerStorageId", storageId))
    .first();

  return referencing !== null;
}

export const setImage = memberMutation({
  permission: "events:manage",
  args: {
    eventId: v.id("events"),
    uploadId: v.id("eventImageUploads"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { eventId, uploadId, storageId }) => {
    const event = await requireEventEditable(ctx, eventId);
    const upload = await ctx.db.get("eventImageUploads", uploadId);

    if (
      !upload ||
      upload.eventId !== eventId ||
      upload.pendingStorageId !== storageId ||
      event.imageUploadId !== uploadId
    ) {
      throw new ConvexError("Event image upload is not valid for this event");
    }

    await validateImageStorage(ctx, storageId, EVENT_IMAGE_MAX_BYTES);
    await ctx.db.patch("events", eventId, {
      bannerStorageId: storageId,
      imageUploadId: undefined,
      updatedAt: Date.now(),
    });
    await ctx.db.delete("eventImageUploads", uploadId);

    if (
      event.bannerStorageId &&
      event.bannerStorageId !== storageId &&
      !(await isStorageInUse(ctx, event.bannerStorageId))
    ) {
      await ctx.storage.delete(event.bannerStorageId);
    }
  },
});

export const cleanupImageUpload = memberMutation({
  permission: "events:manage",
  args: {
    eventId: v.id("events"),
    uploadId: v.id("eventImageUploads"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { eventId, uploadId, storageId }) => {
    const event = await requireEventEditable(ctx, eventId);

    if (event.bannerStorageId === storageId) return;
    const upload = await ctx.db.get("eventImageUploads", uploadId);

    if (
      !upload ||
      upload.eventId !== eventId ||
      upload.pendingStorageId !== storageId ||
      event.imageUploadId !== uploadId
    ) {
      return;
    }

    await ctx.storage.delete(storageId);
    await ctx.db.patch("eventImageUploads", uploadId, {
      pendingStorageId: undefined,
      pendingExpiresAt: undefined,
      updatedAt: Date.now(),
    });
  },
});

export const removeImage = memberMutation({
  permission: "events:manage",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await requireEventEditable(ctx, eventId);

    if (event.imageUploadId) {
      const upload = await ctx.db.get("eventImageUploads", event.imageUploadId);

      if (upload?.eventId === eventId && upload.pendingStorageId) {
        await ctx.storage.delete(upload.pendingStorageId);
      }

      if (upload?.eventId === eventId) {
        await ctx.db.delete("eventImageUploads", upload._id);
      }
    }

    await ctx.db.patch("events", eventId, {
      bannerStorageId: undefined,
      imageUploadId: undefined,
      updatedAt: Date.now(),
    });

    if (event.bannerStorageId && !(await isStorageInUse(ctx, event.bannerStorageId))) {
      await ctx.storage.delete(event.bannerStorageId);
    }
  },
});

export const setStatus = memberMutation({
  permission: "events:manage",
  args: { eventId: v.id("events"), status: eventStatus },
  handler: async (ctx, { eventId, status }) => {
    const event = await requireEventWithMembership(ctx, eventId);
    assertEventLifecycle(event);

    const transition = eventStatusTransition(event.status, status);

    if (transition.kind === "illegal") {
      throw new ConvexError(
        `Cannot change event status from ${transition.from} to ${transition.to}`,
      );
    }

    if (transition.kind === "unchanged") return;

    await ctx.db.patch("events", eventId, {
      ...eventStatusFields(transition.to, event.previewToken),
      updatedAt: Date.now(),
    });

    const updated = await ctx.db.get("events", eventId);

    if (!updated) return;

    if (transition.to === "accepting") {
      await queueWaitlistEmails(ctx, updated, "registration-opened");
    }

    if (transition.to === "closed") {
      await scheduleEventNotification(ctx, {
        orgId: updated.orgId,
        kind: "event.closed",
        event: updated,
        url: eventDashboardUrl(eventId, "settings"),
      });
    }

    if (transition.to === "accepting") {
      await scheduleEventNotification(ctx, {
        orgId: updated.orgId,
        kind: "event.registration_opened",
        event: updated,
        previousStatus: transition.from,
        url: eventDashboardUrl(eventId, "settings"),
      });
    }

    if (transition.event === "publish-to-waitlist" || transition.event === "publish-accepting") {
      await scheduleEventNotification(ctx, {
        orgId: updated.orgId,
        kind: "event.published",
        event: updated,
        url: eventDashboardUrl(eventId, "settings"),
      });
    }
  },
});

export const remove = memberMutation({
  permission: "events:manage",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    await requireEventWithMembership(ctx, eventId);
    await ctx.db.patch("events", eventId, { deletingAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.events.cascadeDelete, { eventId });
  },
});

async function cancelQueuedDelivery(ctx: MutationCtx, delivery: Doc<"emailDeliveries">) {
  if (delivery.status !== "queued" || !delivery.resendEmailId) return;

  try {
    await cancelEmail(ctx, delivery.resendEmailId);
  } catch (error) {
    if (error instanceof Error && isEmailAlreadySentError(error)) return;

    console.error("Could not cancel a queued email while deleting an event", {
      deliveryId: delivery._id,
      err: error,
    });
  }
}

const DELETE_BATCH = 100;

export const cascadeDelete = internalMutation({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get("events", eventId);

    if (!event) return;

    if (event.deletingAt === undefined)
      await ctx.db.patch("events", eventId, { deletingAt: Date.now() });

    const regs = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(regs.map((reg) => ctx.db.delete("registrations", reg._id)));

    if (event) {
      await countRegistrationDays(
        ctx,
        event.orgId,
        regs.map((reg) => reg.createdDay),
        -1,
      );
    }

    const tickets = await ctx.db
      .query("tickets")
      .withIndex("by_event_and_check_in_kind", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(tickets.map((ticket) => ctx.db.delete("tickets", ticket._id)));

    const fields = await ctx.db
      .query("participantFields")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(fields.map((field) => ctx.db.delete("participantFields", field._id)));

    const discountCodes = await ctx.db
      .query("discountCodes")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(discountCodes.map((code) => ctx.db.delete("discountCodes", code._id)));

    const waitlistEntries = await ctx.db
      .query("waitlistEntries")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(waitlistEntries.map((entry) => ctx.db.delete("waitlistEntries", entry._id)));

    const checkoutSessions = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_event_and_deleted_org", (q) =>
        q.eq("eventId", eventId).eq("deletedEvent.orgId", undefined),
      )
      .take(DELETE_BATCH);

    for (const checkout of checkoutSessions) {
      if (checkout.status === "pending") {
        await applyCheckoutEvent(ctx, checkout, { type: "checkout-superseded", now: Date.now() });
      } else if (
        checkout.status === "expired" &&
        checkout.stripeSessionId &&
        checkout.stripeExpiresAt * 1000 > Date.now()
      ) {
        await ctx.scheduler.runAfter(0, internal.checkouts.actions.expireSupersededSession, {
          stripeSessionId: checkout.stripeSessionId,
          stripeExpiresAt: checkout.stripeExpiresAt,
        });
      }

      await ctx.db.patch("checkoutSessions", checkout._id, {
        deletedEvent: { orgId: event.orgId, name: event.name, contactEmail: event.contactEmail },
        fieldValues: {},
      });
    }

    const sponsorUploads = await ctx.db
      .query("badgeSponsorLogoUploads")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(
      sponsorUploads.map(async (upload) => {
        if (upload.pendingStorageId) {
          await ctx.storage.delete(upload.pendingStorageId);
        }

        await ctx.db.delete("badgeSponsorLogoUploads", upload._id);
      }),
    );

    const imageUploads = await ctx.db
      .query("eventImageUploads")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(
      imageUploads.map(async (upload) => {
        if (upload.pendingStorageId) {
          await ctx.storage.delete(upload.pendingStorageId);
        }

        await ctx.db.delete("eventImageUploads", upload._id);
      }),
    );

    const badgeTemplate = await ctx.db
      .query("badgeTemplates")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();

    if (badgeTemplate && sponsorUploads.length < DELETE_BATCH) {
      await Promise.all(
        badgeTemplate.sponsorLogos.map(async (logo) => {
          if (!(await isStorageInUse(ctx, logo.storageId))) {
            await ctx.storage.delete(logo.storageId);
          }
        }),
      );
      await ctx.db.delete("badgeTemplates", badgeTemplate._id);
    }

    const campaigns = await ctx.db
      .query("emailCampaigns")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(
      campaigns.map(async (campaign) => {
        if (campaign.status === "scheduled" && campaign.dispatchFunctionId) {
          await ctx.scheduler.cancel(campaign.dispatchFunctionId);
        }

        await ctx.db.delete("emailCampaigns", campaign._id);
      }),
    );

    const deliveries = await ctx.db
      .query("emailDeliveries")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(deliveries.map((delivery) => cancelQueuedDelivery(ctx, delivery)));
    await Promise.all(deliveries.map((delivery) => ctx.db.delete("emailDeliveries", delivery._id)));

    const confirmationResends = await ctx.db
      .query("confirmationResends")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(
      confirmationResends.map((resend) => ctx.db.delete("confirmationResends", resend._id)),
    );

    if (
      regs.length === DELETE_BATCH ||
      campaigns.length === DELETE_BATCH ||
      deliveries.length === DELETE_BATCH ||
      confirmationResends.length === DELETE_BATCH ||
      tickets.length === DELETE_BATCH ||
      fields.length === DELETE_BATCH ||
      discountCodes.length === DELETE_BATCH ||
      waitlistEntries.length === DELETE_BATCH ||
      checkoutSessions.length === DELETE_BATCH ||
      sponsorUploads.length === DELETE_BATCH ||
      imageUploads.length === DELETE_BATCH
    ) {
      await ctx.scheduler.runAfter(0, internal.events.cascadeDelete, { eventId });

      return;
    }

    const bannerStorageId = event?.bannerStorageId;

    await ctx.db.delete("events", eventId);

    if (bannerStorageId && !(await isStorageInUse(ctx, bannerStorageId))) {
      await ctx.storage.delete(bannerStorageId);
    }
  },
});

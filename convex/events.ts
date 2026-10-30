import { v, ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireAdmin, requireOrganization } from "./lib/auth";
import {
  assertValidStatusTransition,
  getEventWithMembership,
  getPublicEventBySlug,
  requireEventEditable,
  requireEventWithMembership,
} from "@/convex/lib/events";
import { PUBLIC_EVENT_STATUSES, isPublicEventStatus } from "@/shared/event-status";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "@/shared/capped-list";
import { imageStoragePreview, validateImageStorage } from "@/convex/lib/images";
import {
  LIST_LIMIT,
  MIN_CHARGE_CENTS,
  EVENT_IMAGE_MAX_BYTES,
  EVENT_LOCATION_MAX_CHARS,
  WAITLIST_CONFIRMATION_TEXT_MAX_CHARS,
} from "@/shared/limits";
import { isValidEmail } from "./lib/email";
import { assertCoordinates } from "./lib/geo";
import { isEventFull, spotsRemaining, validateCapacity } from "./lib/capacity";
import { eventDashboardUrl, scheduleEventNotification } from "./notifications/notificationTriggers";
import { countOwnSeatHolds } from "@/shared/checkout-attempt";
import { listActiveParticipantFields, listParticipantFields } from "./lib/participantFields";
import { cancelEmail, isEmailAlreadySentError } from "./lib/resend";
import { selectOverviewWorkingSet } from "./lib/orgOverview";
import { uniqueSlug } from "./lib/slug";
import { randomToken } from "./lib/tokens";
import { pendingUploadExpiresAt } from "./uploads";
import { toPublicOrg } from "./organizations";
import { eventStatus, richTextContent } from "./schema";
import { claimSponsorLogoStorage, isStorageInUse } from "./lib/storageReferences";

function lastDaySort(startDate: number | undefined, endDate: number | undefined) {
  return endDate ?? startDate ?? Number.MAX_SAFE_INTEGER;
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

export const listForOrg = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireAdmin(ctx, orgId);

    return toCappedList(
      await ctx.db
        .query("events")
        .withIndex("by_org", (q) => q.eq("orgId", orgId))
        .order("desc")
        .take(CAPPED_LIST_READ_LIMIT),
    );
  },
});

export const workingSetForOrg = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireAdmin(ctx, orgId);

    const [publicGroups, drafts] = await Promise.all([
      Promise.all(
        PUBLIC_EVENT_STATUSES.map((status) =>
          ctx.db
            .query("events")
            .withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", status))
            .order("desc")
            .take(LIST_LIMIT),
        ),
      ),
      ctx.db
        .query("events")
        .withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "draft"))
        .order("desc")
        .take(LIST_LIMIT),
    ]);

    return selectOverviewWorkingSet([...publicGroups.flat(), ...drafts], Date.now()).map(
      (event) => ({
        _id: event._id,
        name: event.name,
        status: event.status,
        startDate: event.startDate,
        endDate: event.endDate,
      }),
    );
  },
});

export const getById = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await getEventWithMembership(ctx, eventId);

    return event
      ? { ...event, ...(await eventImagePreview(ctx, event.bannerStorageId, event.name)) }
      : null;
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
  const fields = (await listActiveParticipantFields(ctx, event._id)).toSorted(
    (a, b) => a.order - b.order,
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

// eslint-disable-next-line @convex-dev/require-access-control -- The public event page returns only public events.
export const getPublic = query({
  args: { eventSlug: v.string(), submissionKey: v.optional(v.string()) },
  handler: async (ctx, { eventSlug, submissionKey }) => {
    const found = await getPublicEventBySlug(ctx, eventSlug);

    if (!found) return null;

    return await publicEventPayload(ctx, { ...found, submissionKey });
  },
});

// eslint-disable-next-line @convex-dev/require-access-control -- The preview returns only the draft event whose token matches.
export const getPreview = query({
  args: { eventSlug: v.string(), token: v.string() },
  handler: async (ctx, { eventSlug, token }) => {
    const event = await ctx.db
      .query("events")
      .withIndex("by_preview_token", (q) => q.eq("previewToken", token))
      .unique();

    if (!event || event.slug !== eventSlug || event.status !== "draft") return null;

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
  const isPublic = isPublicEventStatus(status);

  const eventId = await ctx.db.insert("events", {
    ...fields,
    slug: await uniqueEventSlug(ctx, fields.name),
    status,
    isPublic,
    previewToken: status === "draft" ? randomToken() : undefined,
    ticketPriceCents,
    capacity,
    allowMultipleRegistrationsPerEmail,
    registeredCount: 0,
    checkedInCount: 0,
    waitlistCount: 0,
    heldCount: 0,
    lastDaySort: lastDaySort(fields.startDate, fields.endDate),
    updatedAt: Date.now(),
  });

  return eventId;
}

export const create = mutation({
  args: { name: v.string() },
  handler: async (ctx, { name }) => {
    const org = await requireOrganization(ctx);
    await requireAdmin(ctx, org._id);

    return await insertEvent(ctx, { orgId: org._id, name });
  },
});

const DUPLICATE_BATCH = 100;

async function copyDiscountCodeBatch(
  ctx: MutationCtx,
  {
    sourceEventId,
    duplicatedEventId,
    cursor,
  }: {
    sourceEventId: Id<"events">;
    duplicatedEventId: Id<"events">;
    cursor: string | null;
  },
): Promise<string | null> {
  const page = await ctx.db
    .query("discountCodes")
    .withIndex("by_event", (q) => q.eq("eventId", sourceEventId))
    .paginate({ numItems: DUPLICATE_BATCH, cursor });

  const now = Date.now();

  for (const discountCode of page.page) {
    await ctx.db.insert("discountCodes", {
      ...withoutSystemFields(discountCode),
      eventId: duplicatedEventId,
      usedCount: 0,
      updatedAt: now,
    });
  }

  return page.isDone ? null : page.continueCursor;
}

export const copyRemainingDiscountCodes = internalMutation({
  args: {
    sourceEventId: v.id("events"),
    duplicatedEventId: v.id("events"),
    cursor: v.string(),
  },
  handler: async (ctx, { sourceEventId, duplicatedEventId, cursor }) => {
    if (!(await ctx.db.get("events", duplicatedEventId))) return;

    const nextCursor = await copyDiscountCodeBatch(ctx, {
      sourceEventId,
      duplicatedEventId,
      cursor,
    });

    if (nextCursor) {
      await ctx.scheduler.runAfter(0, internal.events.copyRemainingDiscountCodes, {
        sourceEventId,
        duplicatedEventId,
        cursor: nextCursor,
      });
    }
  },
});

export const duplicate = mutation({
  args: { eventId: v.id("events"), name: v.string() },
  handler: async (ctx, { eventId, name }) => {
    const source = await requireEventWithMembership(ctx, eventId);
    const trimmedName = name.trim();

    if (trimmedName === "") throw new ConvexError("Name is required");

    const now = Date.now();

    const duplicatedEventId = await ctx.db.insert("events", {
      ...withoutSystemFields(source),
      name: trimmedName,
      slug: await uniqueEventSlug(ctx, trimmedName),
      status: "draft",
      isPublic: false,
      previewToken: randomToken(),
      imageUploadId: undefined,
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

    const nextCursor = await copyDiscountCodeBatch(ctx, {
      sourceEventId: eventId,
      duplicatedEventId,
      cursor: null,
    });

    if (nextCursor) {
      await ctx.scheduler.runAfter(0, internal.events.copyRemainingDiscountCodes, {
        sourceEventId: eventId,
        duplicatedEventId,
        cursor: nextCursor,
      });
    }

    const template = await ctx.db
      .query("printableTemplates")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();

    if (template) {
      const duplicatedTemplateId = await ctx.db.insert("printableTemplates", {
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

export const update = mutation({
  args: {
    eventId: v.id("events"),
    name: v.optional(v.string()),
    slug: v.optional(v.string()),
    description: v.optional(richTextContent),
    location: v.optional(v.union(v.string(), v.null())),
    latitude: v.optional(v.union(v.number(), v.null())),
    longitude: v.optional(v.union(v.number(), v.null())),
    startDate: v.optional(v.union(v.number(), v.null())),
    endDate: v.optional(v.union(v.number(), v.null())),
    contactEmail: v.optional(v.union(v.string(), v.null())),
    ticketPriceCents: v.optional(v.number()),
    allowMultipleRegistrationsPerEmail: v.optional(v.boolean()),
    capacity: v.optional(v.number()),
    waitlistConfirmationText: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (
    ctx,
    {
      eventId,
      name,
      slug,
      description,
      location,
      latitude,
      longitude,
      startDate,
      endDate,
      contactEmail,
      ticketPriceCents,
      allowMultipleRegistrationsPerEmail,
      capacity,
      waitlistConfirmationText,
    },
  ) => {
    const event = await requireEventEditable(ctx, eventId);

    const patch: Partial<Doc<"events">> = { updatedAt: Date.now() };

    if (name !== undefined) {
      const trimmedName = name.trim();

      if (trimmedName === "") throw new ConvexError("Name is required");

      patch.name = trimmedName;
    }

    if (description !== undefined) {
      patch.description = description;
    }

    if (allowMultipleRegistrationsPerEmail !== undefined) {
      patch.allowMultipleRegistrationsPerEmail = allowMultipleRegistrationsPerEmail;
    }

    if (contactEmail !== undefined) {
      if (contactEmail === null) {
        patch.contactEmail = undefined;
      } else {
        const trimmedContactEmail = contactEmail.trim();

        if (!isValidEmail(trimmedContactEmail)) {
          throw new ConvexError("Enter a valid contact email");
        }

        patch.contactEmail = trimmedContactEmail;
      }
    }

    if (startDate !== undefined || endDate !== undefined) {
      const nextStartDate = startDate === undefined ? event.startDate : (startDate ?? undefined);
      const nextEndDate = endDate === undefined ? event.endDate : (endDate ?? undefined);

      if (nextStartDate !== undefined && nextEndDate !== undefined && nextEndDate < nextStartDate) {
        throw new ConvexError("End date can't be before the start date");
      }

      patch.startDate = nextStartDate;
      patch.endDate = nextEndDate;
      patch.lastDaySort = lastDaySort(nextStartDate, nextEndDate);
    }

    const clearsLocation = location === null || (location !== undefined && location.trim() === "");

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
      const trimmedLocation = location.trim();

      if (trimmedLocation.length > EVENT_LOCATION_MAX_CHARS) {
        throw new ConvexError(`Location must be ${EVENT_LOCATION_MAX_CHARS} characters or fewer`);
      }

      patch.location = trimmedLocation;

      if (trimmedLocation !== event.location) {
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
      if (
        waitlistConfirmationText !== null &&
        waitlistConfirmationText.length > WAITLIST_CONFIRMATION_TEXT_MAX_CHARS
      ) {
        throw new ConvexError(
          `Confirmation text must be ${WAITLIST_CONFIRMATION_TEXT_MAX_CHARS} characters or fewer`,
        );
      }

      patch.waitlistConfirmationText = waitlistConfirmationText ?? undefined;
    }

    if (ticketPriceCents !== undefined) {
      if (ticketPriceCents < 0) throw new ConvexError("Ticket price cannot be negative");

      if (ticketPriceCents > 0 && ticketPriceCents < MIN_CHARGE_CENTS) {
        throw new ConvexError("Ticket price must be at least $0.50 or free");
      }

      patch.ticketPriceCents = Math.round(ticketPriceCents);
    }

    if (capacity !== undefined) {
      const next = validateCapacity(capacity);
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

    if (wasFull !== isEventFull(updated)) {
      await scheduleEventNotification(ctx, {
        orgId: updated.orgId,
        kind: isEventFull(updated) ? "event.full" : "event.space_available",
        event: updated,
        url: eventDashboardUrl(eventId, "participants"),
      });
    }
  },
});

export const regeneratePreviewToken = mutation({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await requireEventEditable(ctx, eventId);

    if (event.status !== "draft") {
      throw new ConvexError("Preview links are only available for draft events");
    }

    const previewToken = randomToken();

    await ctx.db.patch("events", eventId, { previewToken, updatedAt: Date.now() });

    return previewToken;
  },
});

export const generateImageUploadUrl = mutation({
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
      await ctx.db.patch("events", eventId, { imageUploadId: uploadId, updatedAt: now });
    } else {
      uploadId = await ctx.db.insert("eventImageUploads", {
        orgId: event.orgId,
        eventId,
        pendingExpiresAt: pendingUploadExpiresAt(now),
        updatedAt: now,
      });
      await ctx.db.patch("events", eventId, { imageUploadId: uploadId, updatedAt: now });
    }

    return { uploadUrl: await ctx.storage.generateUploadUrl(), uploadId };
  },
});

export const registerImageStorage = mutation({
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

export const setImage = mutation({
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

export const cleanupImageUpload = mutation({
  args: {
    eventId: v.id("events"),
    uploadId: v.id("eventImageUploads"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { eventId, uploadId, storageId }) => {
    const event = await ctx.db.get("events", eventId);

    if (!event) throw new ConvexError("Event not found");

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

    await requireAdmin(ctx, event.orgId);
    await ctx.storage.delete(storageId);
    await ctx.db.patch("eventImageUploads", uploadId, {
      pendingStorageId: undefined,
      pendingExpiresAt: undefined,
      updatedAt: Date.now(),
    });
  },
});

export const removeImage = mutation({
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

export const setStatus = mutation({
  args: { eventId: v.id("events"), status: eventStatus },
  handler: async (ctx, { eventId, status }) => {
    const event = await ctx.db.get("events", eventId);

    if (!event) throw new ConvexError("Event not found");
    await requireAdmin(ctx, event.orgId);
    assertValidStatusTransition(event.status, status);

    const previousStatus = event.status;
    const isPublic = isPublicEventStatus(status);

    const patch: Partial<Doc<"events">> = {
      status,
      isPublic,
      updatedAt: Date.now(),
    };

    if (previousStatus === "draft" && status !== "draft") {
      patch.previewToken = undefined;
    }

    await ctx.db.patch("events", eventId, patch);

    if (event.status !== "accepting" && status === "accepting") {
      await ctx.scheduler.runAfter(0, internal.waitlist.queueNotificationBatch, { eventId });
    }

    const updated = await ctx.db.get("events", eventId);

    if (!updated) return;

    if (previousStatus !== status && status === "closed") {
      await scheduleEventNotification(ctx, {
        orgId: updated.orgId,
        kind: "event.closed",
        event: updated,
        url: eventDashboardUrl(eventId, "settings"),
      });
    }

    if (previousStatus !== status && status === "accepting") {
      await scheduleEventNotification(ctx, {
        orgId: updated.orgId,
        kind: "event.registration_opened",
        event: updated,
        previousStatus,
        url: eventDashboardUrl(eventId, "settings"),
      });
    }

    if (previousStatus === "draft" && (status === "waitlist" || status === "accepting")) {
      await scheduleEventNotification(ctx, {
        orgId: updated.orgId,
        kind: "event.published",
        event: updated,
        url: eventDashboardUrl(eventId, "settings"),
      });
    }
  },
});

export const remove = mutation({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get("events", eventId);

    if (!event) throw new ConvexError("Event not found");
    await requireAdmin(ctx, event.orgId);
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
    const regs = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(regs.map((reg) => ctx.db.delete("registrations", reg._id)));

    const tickets = await ctx.db
      .query("tickets")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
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
      .withIndex("by_event_and_email", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(
      checkoutSessions.map((checkout) => ctx.db.delete("checkoutSessions", checkout._id)),
    );

    const sponsorUploads = await ctx.db
      .query("printableSponsorLogoUploads")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(
      sponsorUploads.map(async (upload) => {
        if (upload.pendingStorageId) {
          await ctx.storage.delete(upload.pendingStorageId);
        }

        await ctx.db.delete("printableSponsorLogoUploads", upload._id);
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

    const templates = await ctx.db
      .query("printableTemplates")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(
      templates.map(async (template) => {
        await Promise.all(
          template.sponsorLogos.map(async (logo) => {
            if (!(await isStorageInUse(ctx, logo.storageId))) {
              await ctx.storage.delete(logo.storageId);
            }
          }),
        );
        await ctx.db.delete("printableTemplates", template._id);
      }),
    );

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

    if (
      regs.length === DELETE_BATCH ||
      campaigns.length === DELETE_BATCH ||
      deliveries.length === DELETE_BATCH ||
      tickets.length === DELETE_BATCH ||
      fields.length === DELETE_BATCH ||
      discountCodes.length === DELETE_BATCH ||
      waitlistEntries.length === DELETE_BATCH ||
      checkoutSessions.length === DELETE_BATCH ||
      sponsorUploads.length === DELETE_BATCH ||
      imageUploads.length === DELETE_BATCH ||
      templates.length === DELETE_BATCH
    ) {
      await ctx.scheduler.runAfter(0, internal.events.cascadeDelete, { eventId });

      return;
    }

    const event = await ctx.db.get("events", eventId);
    const bannerStorageId = event?.bannerStorageId;

    await ctx.db.delete("events", eventId);

    if (bannerStorageId && !(await isStorageInUse(ctx, bannerStorageId))) {
      await ctx.storage.delete(bannerStorageId);
    }
  },
});

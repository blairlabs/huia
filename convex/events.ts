import { v, ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireAdmin, requireMembership, requireOrganization } from "./lib/auth";
import {
  assertValidStatusTransition,
  getEventWithMembership,
  getPublicEventBySlug,
  requireEventEditable,
} from "@/convex/lib/events";
import { PUBLIC_EVENT_STATUSES, isPublicEventStatus } from "@/convex/lib/eventStatus";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "./lib/cappedList";
import { imageStoragePreview, validateImageStorage } from "@/convex/lib/images";
import {
  LIST_LIMIT,
  MIN_CHARGE_CENTS,
  EVENT_LOCATION_MAX_CHARS,
  WAITLIST_CONFIRMATION_TEXT_MAX_CHARS,
} from "./lib/limits";
import { assertCoordinates } from "./lib/geo";
import { spotsRemaining, validateCapacity } from "./lib/capacity";
import { listActiveParticipantFields } from "./lib/participantFields";
import { cancelEmail } from "./lib/resend";
import { selectOverviewWorkingSet } from "./lib/orgOverview";
import { uniqueSlug } from "./lib/slug";
import { pendingUploadExpiresAt } from "./uploads";
import { toPublicOrg } from "./organizations";
import { eventStatus, richTextContent } from "./schema";

const EVENT_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

/** The last calendar day an Event covers; a single-day Event ends when it starts. */
function lastDaySort(startDate: number | undefined, endDate: number | undefined) {
  return endDate ?? startDate ?? Number.MAX_SAFE_INTEGER;
}

async function eventImagePreview(
  ctx: QueryCtx,
  storageId: Id<"_storage"> | undefined,
  alt: string,
) {
  const image = await imageStoragePreview(ctx, storageId, alt, "Event image");

  return { imageUrl: image.url, imagePreview: image.preview };
}

// Event slugs are unique across the site, because the public URL is
// /events/$slug.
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
    await requireMembership(ctx, orgId);

    return toCappedList(
      await ctx.db
        .query("events")
        .withIndex("by_org", (q) => q.eq("orgId", orgId))
        .order("desc")
        .take(CAPPED_LIST_READ_LIMIT),
    );
  },
});

/** Current, upcoming, and draft events for the org Overview (ended excluded, capped). */
export const workingSetForOrg = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireMembership(ctx, orgId);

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

// Public event page: returns only public events.
// eslint-disable-next-line @convex-dev/require-access-control
export const getPublic = query({
  args: { eventSlug: v.string() },
  handler: async (ctx, { eventSlug }) => {
    const found = await getPublicEventBySlug(ctx, eventSlug);

    if (!found) return null;
    const { org, event } = found;

    const fields = (await listActiveParticipantFields(ctx, event._id)).toSorted(
      (a, b) => a.order - b.order,
    );

    return {
      event: {
        ...event,
        spotsRemaining: spotsRemaining(event),
        imageUrl: event.bannerStorageId ? await ctx.storage.getUrl(event.bannerStorageId) : null,
      },
      org: await toPublicOrg(ctx, org),
      fields,
    };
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

// Inserts an event with its slug, sort keys, and counters derived. Callers
// check authorisation first.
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

export const update = mutation({
  args: {
    eventId: v.id("events"),
    name: v.optional(v.string()),
    slug: v.optional(v.string()),
    description: v.optional(richTextContent),
    // null clears the label and its coordinates; undefined leaves both unchanged.
    location: v.optional(v.union(v.string(), v.null())),
    // Coordinates are set and cleared together with the label.
    latitude: v.optional(v.union(v.number(), v.null())),
    longitude: v.optional(v.union(v.number(), v.null())),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
    contactEmail: v.optional(v.string()),
    ticketPriceCents: v.optional(v.number()),
    allowMultipleRegistrationsPerEmail: v.optional(v.boolean()),
    // 0 means unlimited. null is not accepted: a missing capacity is unchanged.
    capacity: v.optional(v.number()),
    // null clears the text; undefined leaves it unchanged.
    waitlistConfirmationText: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (
    ctx,
    {
      eventId,
      slug,
      location,
      latitude,
      longitude,
      ticketPriceCents,
      capacity,
      waitlistConfirmationText,
      ...rest
    },
  ) => {
    const event = await requireEventEditable(ctx, eventId);

    const patch: Partial<Doc<"events">> = { updatedAt: Date.now(), ...rest };

    const clearsLocation = location === null || (location !== undefined && location.trim() === "");

    if (clearsLocation) {
      // Coordinates supplied beside a blank label would be invisible, so reject
      // them instead of dropping the pin after reporting success.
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

      // A renamed label without new coordinates would leave the old pin on the
      // previous place. The coordinate block below re-sets a pin when supplied.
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

    // A pin without a label is invisible on the public page. Check what the
    // event will hold after this patch, not only the label supplied here, so a
    // caller that omits location cannot leave coordinates without a name.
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

    if (rest.startDate !== undefined || rest.endDate !== undefined) {
      patch.lastDaySort = lastDaySort(
        rest.startDate ?? event.startDate,
        rest.endDate ?? event.endDate,
      );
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

      // Validate the raw value before rounding: a positive sub-cent price would
      // otherwise round down to 0 and silently become a free ticket.
      if (ticketPriceCents > 0 && ticketPriceCents < MIN_CHARGE_CENTS) {
        throw new ConvexError("Ticket price must be at least $0.50 or free");
      }

      patch.ticketPriceCents = Math.round(ticketPriceCents);
    }

    if (capacity !== undefined) {
      const next = validateCapacity(capacity);
      const committed = event.registeredCount + event.heldCount;

      // Lowering below what is already taken would make the Event overbooked
      // with no way to honour it. Freeing Registrations first lowers this.
      if (next > 0 && next < committed) {
        throw new ConvexError(
          `Capacity can't be lower than the ${committed} people already registered or checking out`,
        );
      }

      patch.capacity = next;
    }

    await ctx.db.patch("events", eventId, patch);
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

    // A freshly uploaded blob is never yet referenced as a banner. Rejecting a
    // storageId that is already some event's live banner stops a member (who can
    // edit any draft) from claiming another event's banner blob and then having
    // it deleted via cleanup/re-upload.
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

    if (event.bannerStorageId && event.bannerStorageId !== storageId) {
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

    await requireMembership(ctx, event.orgId);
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

    if (event.bannerStorageId) {
      await ctx.storage.delete(event.bannerStorageId);
    }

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
  },
});

export const setStatus = mutation({
  args: { eventId: v.id("events"), status: eventStatus },
  handler: async (ctx, { eventId, status }) => {
    const event = await ctx.db.get("events", eventId);

    if (!event) throw new ConvexError("Event not found");
    await requireAdmin(ctx, event.orgId);
    assertValidStatusTransition(event.status, status);
    const isPublic = isPublicEventStatus(status);
    await ctx.db.patch("events", eventId, {
      status,
      isPublic,
      updatedAt: Date.now(),
    });

    if (event.status !== "accepting" && status === "accepting") {
      await ctx.scheduler.runAfter(0, internal.waitlist.queueNotificationBatch, { eventId });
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

// Best effort: drop a queued campaign email the Resend component has not sent
// yet. The component throws once the email has gone to Resend; that is fine.
async function cancelQueuedDelivery(ctx: MutationCtx, delivery: Doc<"emailDeliveries">) {
  if (delivery.status !== "queued" || !delivery.resendEmailId) return;

  try {
    await cancelEmail(ctx, delivery.resendEmailId);
  } catch {
    // Already sent.
  }
}

// Number of child documents deleted per transaction. Each invocation reschedules
// itself until the event and all of its children are gone, keeping every
// transaction within Convex's read/write limits regardless of event size.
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

    // At most one printable template per event; remove it and its sponsor
    // logo assets alongside the other children.
    const templates = await ctx.db
      .query("printableTemplates")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(
      templates.map(async (template) => {
        await Promise.all(template.sponsorLogos.map((logo) => ctx.storage.delete(logo.storageId)));
        await ctx.db.delete("printableTemplates", template._id);
      }),
    );

    // Stop scheduled campaigns from firing. A campaign already sending stops on
    // its own: each dispatch step exits once the campaign is gone.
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

    if (event?.bannerStorageId) {
      await ctx.storage.delete(event.bannerStorageId);
    }

    await ctx.db.delete("events", eventId);
  },
});

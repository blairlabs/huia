import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { normalizeBadgeConfig, saveTemplateArgsSchema } from "@/shared/badge-config";
import { requireAdmin } from "./lib/auth";
import { validateImageStorage } from "./lib/images";
import { SPONSOR_LOGO_MAX_BYTES } from "@/shared/limits";
import { zMutation } from "./lib/zodMutations";
import { pendingUploadExpiresAt } from "./uploads";

const MAX_SPONSOR_LOGOS = 10;

type SponsorLogoInput = {
  storageId: Id<"_storage">;
  order: number;
};

function normalizeSponsorLogos(logos: SponsorLogoInput[]) {
  if (logos.length > MAX_SPONSOR_LOGOS) {
    throw new ConvexError(`You can add at most ${MAX_SPONSOR_LOGOS} sponsor logos`);
  }

  const seenIds = new Set<Id<"_storage">>();

  return logos
    .map((logo) => {
      if (seenIds.has(logo.storageId)) throw new ConvexError("Sponsor logos must be unique");
      seenIds.add(logo.storageId);

      if (!Number.isFinite(logo.order))
        throw new ConvexError("Sponsor logo order must be a number");

      return {
        storageId: logo.storageId,
        order: Math.round(logo.order),
      };
    })
    .toSorted((a, b) => a.order - b.order)
    .map((logo, index) => Object.assign(logo, { order: index }));
}

async function requireTemplateEvent(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<Doc<"events"> | null> {
  const event = await ctx.db.get("events", eventId);

  if (!event) return null;
  await requireAdmin(ctx, event.orgId);

  return event;
}

async function getTemplateForEvent(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<Doc<"printableTemplates"> | null> {
  return ctx.db
    .query("printableTemplates")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .unique();
}

export const getTemplate = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await requireTemplateEvent(ctx, eventId);

    if (!event) return null;

    const template = await getTemplateForEvent(ctx, eventId);

    if (!template) return null;

    const sponsorLogos = (
      await Promise.all(
        template.sponsorLogos.map(async (logo) => {
          const url = await ctx.storage.getUrl(logo.storageId);

          return url ? { ...logo, url } : null;
        }),
      )
    ).filter(
      (logo): logo is { storageId: Id<"_storage">; order: number; url: string } => logo !== null,
    );

    return { ...template, sponsorLogos };
  },
});

export const saveTemplate = zMutation({
  args: saveTemplateArgsSchema,
  handler: async (ctx, args) => {
    const event = await ctx.db.get("events", args.eventId);

    if (!event) throw new ConvexError("Event not found");
    await requireAdmin(ctx, event.orgId);

    const { eventId, ...config } = args;

    const patch = {
      ...normalizeBadgeConfig(config),
      updatedAt: Date.now(),
    };

    const existing = await getTemplateForEvent(ctx, eventId);

    if (existing) {
      await ctx.db.patch("printableTemplates", existing._id, patch);

      return ctx.db.get("printableTemplates", existing._id);
    }

    const id = await ctx.db.insert("printableTemplates", {
      eventId,
      sponsorLogos: [],
      ...patch,
    });

    return ctx.db.get("printableTemplates", id);
  },
});

async function requireTemplateForMutation(
  ctx: MutationCtx,
  eventId: Id<"events">,
): Promise<{ template: Doc<"printableTemplates">; orgId: Id<"organizations"> }> {
  const event = await ctx.db.get("events", eventId);

  if (!event) throw new ConvexError("Event not found");
  await requireAdmin(ctx, event.orgId);
  const template = await getTemplateForEvent(ctx, eventId);

  if (!template) throw new ConvexError("Save the badge template before adding sponsor logos");

  return { template, orgId: event.orgId };
}

export const generateSponsorUploadUrl = mutation({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const { template, orgId } = await requireTemplateForMutation(ctx, eventId);
    const now = Date.now();

    const uploadId = await ctx.db.insert("printableSponsorLogoUploads", {
      orgId,
      eventId,
      templateId: template._id,
      pendingExpiresAt: pendingUploadExpiresAt(now),
      updatedAt: now,
    });

    return { uploadUrl: await ctx.storage.generateUploadUrl(), uploadId };
  },
});

export const registerSponsorLogoStorage = mutation({
  args: {
    eventId: v.id("events"),
    storageId: v.id("_storage"),
    uploadId: v.id("printableSponsorLogoUploads"),
  },
  handler: async (ctx, { eventId, storageId, uploadId }) => {
    const { template } = await requireTemplateForMutation(ctx, eventId);
    const upload = await ctx.db.get("printableSponsorLogoUploads", uploadId);

    if (
      !upload ||
      upload.eventId !== eventId ||
      upload.templateId !== template._id ||
      upload.claimedStorageId !== undefined
    ) {
      throw new ConvexError("Sponsor logo upload is not valid for this template");
    }

    if (upload.pendingStorageId && upload.pendingStorageId !== storageId) {
      await ctx.storage.delete(upload.pendingStorageId);
    }

    const now = Date.now();
    await ctx.db.patch("printableSponsorLogoUploads", uploadId, {
      pendingStorageId: storageId,
      pendingExpiresAt: pendingUploadExpiresAt(now),
      updatedAt: now,
    });
  },
});

export const addSponsorLogo = mutation({
  args: {
    eventId: v.id("events"),
    storageId: v.id("_storage"),
    uploadId: v.id("printableSponsorLogoUploads"),
  },
  handler: async (ctx, { eventId, storageId, uploadId }) => {
    const { template } = await requireTemplateForMutation(ctx, eventId);
    const upload = await ctx.db.get("printableSponsorLogoUploads", uploadId);

    if (
      !upload ||
      upload.eventId !== eventId ||
      upload.templateId !== template._id ||
      upload.claimedStorageId !== undefined
    ) {
      throw new ConvexError("Sponsor logo upload is not valid for this template");
    }

    if (upload.pendingStorageId !== storageId) {
      throw new ConvexError("Sponsor logo upload is not valid for this template");
    }

    if (template.sponsorLogos.length >= MAX_SPONSOR_LOGOS) {
      await ctx.storage.delete(storageId);
      await ctx.db.delete("printableSponsorLogoUploads", uploadId);
      throw new ConvexError(`You can add at most ${MAX_SPONSOR_LOGOS} sponsor logos`);
    }

    await validateImageStorage(ctx, storageId, SPONSOR_LOGO_MAX_BYTES);
    await ctx.db.patch("printableSponsorLogoUploads", uploadId, {
      claimedStorageId: storageId,
      pendingStorageId: undefined,
      pendingExpiresAt: undefined,
      updatedAt: Date.now(),
    });
    await ctx.db.patch("printableTemplates", template._id, {
      sponsorLogos: normalizeSponsorLogos([
        ...template.sponsorLogos,
        { storageId, order: template.sponsorLogos.length },
      ]),
      updatedAt: Date.now(),
    });
  },
});

export const cleanupSponsorLogoUpload = mutation({
  args: {
    eventId: v.id("events"),
    uploadId: v.id("printableSponsorLogoUploads"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { eventId, uploadId, storageId }) => {
    const { template } = await requireTemplateForMutation(ctx, eventId);
    const upload = await ctx.db.get("printableSponsorLogoUploads", uploadId);

    if (
      !upload ||
      upload.eventId !== eventId ||
      upload.templateId !== template._id ||
      upload.claimedStorageId !== undefined
    ) {
      return;
    }

    if (!upload.pendingStorageId || upload.pendingStorageId !== storageId) return;
    await ctx.storage.delete(upload.pendingStorageId);
    await ctx.db.patch("printableSponsorLogoUploads", uploadId, {
      pendingStorageId: undefined,
      pendingExpiresAt: undefined,
      updatedAt: Date.now(),
    });
  },
});

export const removeSponsorLogo = mutation({
  args: { eventId: v.id("events"), storageId: v.id("_storage") },
  handler: async (ctx, { eventId, storageId }) => {
    const { template } = await requireTemplateForMutation(ctx, eventId);

    if (!template.sponsorLogos.some((logo) => logo.storageId === storageId)) return;
    await ctx.storage.delete(storageId);

    const upload = await ctx.db
      .query("printableSponsorLogoUploads")
      .withIndex("by_claimed_storage", (q) => q.eq("claimedStorageId", storageId))
      .unique();

    if (upload?.templateId === template._id)
      await ctx.db.delete("printableSponsorLogoUploads", upload._id);
    await ctx.db.patch("printableTemplates", template._id, {
      sponsorLogos: normalizeSponsorLogos(
        template.sponsorLogos.filter((logo) => logo.storageId !== storageId),
      ),
      updatedAt: Date.now(),
    });
  },
});

export const recordBadgeReprint = mutation({
  args: {
    eventId: v.id("events"),
    registrationId: v.id("registrations"),
  },
  handler: async (ctx, { eventId, registrationId }) => {
    const registration = await ctx.db.get("registrations", registrationId);

    if (!registration || registration.eventId !== eventId) {
      throw new ConvexError("Participant not found");
    }

    const event = await ctx.db.get("events", eventId);

    if (!event) throw new ConvexError("Event not found");

    const membership = await requireAdmin(ctx, event.orgId);

    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
      .unique();

    if (!ticket) throw new ConvexError("Ticket not found");

    const now = Date.now();
    const count = ticket.badgeReprintCount + 1;

    await ctx.db.insert("badgeReprints", {
      eventId,
      registrationId,
      membershipId: membership._id,
      reprintedAt: now,
    });
    await ctx.db.patch("tickets", ticket._id, {
      badgeReprintCount: count,
      lastBadgeReprintedAt: now,
      lastBadgeReprintedBy: membership._id,
      updatedAt: now,
    });

    return { reprintedAt: now, count };
  },
});

export const reorderSponsorLogos = mutation({
  args: {
    eventId: v.id("events"),
    storageIds: v.array(v.id("_storage")),
  },
  handler: async (ctx, { eventId, storageIds }) => {
    const { template } = await requireTemplateForMutation(ctx, eventId);
    const currentIds = new Set(template.sponsorLogos.map((logo) => logo.storageId));
    const requestedIds = new Set(storageIds);

    if (currentIds.size !== storageIds.length || requestedIds.size !== storageIds.length) {
      throw new ConvexError("Sponsor logo order is invalid");
    }

    for (const storageId of storageIds) {
      if (!currentIds.has(storageId)) throw new ConvexError("Sponsor logo order is invalid");
    }

    await ctx.db.patch("printableTemplates", template._id, {
      sponsorLogos: storageIds.map((storageId, order) => ({ storageId, order })),
      updatedAt: Date.now(),
    });
  },
});

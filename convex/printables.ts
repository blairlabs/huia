import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import {
  type BadgeLineInput,
  type BadgeConfigInput,
  countryFlagFieldKeys,
  createTemplateArgsSchema,
  firstBadgeConfigError,
  MAX_PRINTABLE_NAME_LENGTH,
  normalizeBadgeConfig,
  saveTemplateArgsSchema,
} from "@/shared/badge-config";
import {
  MAX_PRINTABLE_TEMPLATES,
  MAX_SPONSOR_UPLOAD_RECORDS,
  releaseSponsorLogoStorage,
} from "./lib/printableTemplates";
import { requireAdmin } from "./lib/auth";
import { validateImageStorage } from "./lib/images";
import { LIST_LIMIT, SPONSOR_LOGO_MAX_BYTES } from "@/shared/limits";
import { zMutation } from "./lib/zodMutations";
import { pendingUploadExpiresAt } from "./uploads";
import { listActiveParticipantFields } from "./lib/participantFields";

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

async function requireEventAdmin(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<Doc<"events"> | null> {
  const event = await ctx.db.get("events", eventId);

  if (!event) return null;
  await requireAdmin(ctx, event.orgId);

  return event;
}

async function requireTemplate(
  ctx: QueryCtx,
  templateId: Id<"printableTemplates">,
): Promise<{ template: Doc<"printableTemplates">; orgId: Id<"organizations"> }> {
  const template = await ctx.db.get("printableTemplates", templateId);

  if (!template) throw new ConvexError("Printable not found");
  const event = await requireEventAdmin(ctx, template.eventId);

  if (!event) throw new ConvexError("Event not found");

  return { template, orgId: event.orgId };
}

async function listEventTemplates(ctx: QueryCtx, eventId: Id<"events">) {
  return ctx.db
    .query("printableTemplates")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .take(MAX_PRINTABLE_TEMPLATES);
}

function normalizeTemplateName(name: string): string {
  const trimmed = name.trim();

  if (!trimmed) throw new ConvexError("Give the printable a name");

  if (trimmed.length > MAX_PRINTABLE_NAME_LENGTH) {
    throw new ConvexError(`Printable names can be at most ${MAX_PRINTABLE_NAME_LENGTH} characters`);
  }

  return trimmed;
}

async function assertTemplateCapacity(ctx: QueryCtx, eventId: Id<"events">): Promise<void> {
  if ((await listEventTemplates(ctx, eventId)).length >= MAX_PRINTABLE_TEMPLATES) {
    throw new ConvexError(`An event can have at most ${MAX_PRINTABLE_TEMPLATES} printables`);
  }
}

async function validatedBadgeConfig(
  ctx: QueryCtx,
  eventId: Id<"events">,
  config: BadgeConfigInput,
) {
  const error = firstBadgeConfigError(config);

  if (error) throw new ConvexError(error);
  const normalized = normalizeBadgeConfig(config);
  await assertCountryFlagFields(ctx, eventId, normalized.lines);

  return normalized;
}

async function assertCountryFlagFields(
  ctx: QueryCtx,
  eventId: Id<"events">,
  lines: BadgeLineInput[],
): Promise<void> {
  const fieldKeys = countryFlagFieldKeys(lines);

  if (fieldKeys.length === 0) return;
  const fields = await listActiveParticipantFields(ctx, eventId);

  const countryKeys = new Set(
    fields.flatMap((field) => (field.type === "country" ? [field.key] : [])),
  );

  if (fieldKeys.some((fieldKey) => !countryKeys.has(fieldKey))) {
    throw new ConvexError("Choose an active Country Participant Field for each flag");
  }
}

export const listTemplates = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await requireEventAdmin(ctx, eventId);

    if (!event) return [];

    return (await listEventTemplates(ctx, eventId))
      .map(({ _id, name, kind, updatedAt }) => ({ _id, name, kind, updatedAt }))
      .toSorted((a, b) => a.name.localeCompare(b.name));
  },
});

export const getTemplateBreadcrumb = query({
  args: { templateId: v.id("printableTemplates") },
  handler: async (ctx, { templateId }) => {
    const template = await ctx.db.get("printableTemplates", templateId);

    if (!template || !(await requireEventAdmin(ctx, template.eventId))) return null;

    return { name: template.name };
  },
});

export const getTemplate = query({
  args: { templateId: v.id("printableTemplates") },
  handler: async (ctx, { templateId }) => {
    const template = await ctx.db.get("printableTemplates", templateId);

    if (!template || !(await requireEventAdmin(ctx, template.eventId))) return null;

    return withSponsorLogoUrls(ctx, template);
  },
});

export const getReprintBadgeTemplate = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    if (!(await requireEventAdmin(ctx, eventId))) return null;

    const [template] = (await listEventTemplates(ctx, eventId))
      .filter((candidate) => candidate.kind === "badge")
      .toSorted((a, b) => b.updatedAt - a.updatedAt);

    return template ? withSponsorLogoUrls(ctx, template) : null;
  },
});

async function withSponsorLogoUrls(ctx: QueryCtx, template: Doc<"printableTemplates">) {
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
}

export const createTemplate = zMutation({
  args: createTemplateArgsSchema,
  handler: async (ctx, { eventId, name, ...config }) => {
    const event = await requireEventAdmin(ctx, eventId);

    if (!event) throw new ConvexError("Event not found");
    await assertTemplateCapacity(ctx, eventId);

    const normalized = await validatedBadgeConfig(ctx, eventId, config);

    return ctx.db.insert("printableTemplates", {
      eventId,
      name: normalizeTemplateName(name),
      sponsorLogos: [],
      ...normalized,
      updatedAt: Date.now(),
    });
  },
});

export const saveTemplate = zMutation({
  args: saveTemplateArgsSchema,
  handler: async (ctx, { templateId, ...config }) => {
    const { template } = await requireTemplate(ctx, templateId);

    if (config.kind !== template.kind) {
      throw new ConvexError("A printable cannot change its kind");
    }

    const normalized = await validatedBadgeConfig(ctx, template.eventId, config);
    await ctx.db.patch("printableTemplates", templateId, {
      ...normalized,
      updatedAt: Date.now(),
    });

    return ctx.db.get("printableTemplates", templateId);
  },
});

export const renameTemplate = mutation({
  args: { templateId: v.id("printableTemplates"), name: v.string() },
  handler: async (ctx, { templateId, name }) => {
    await requireTemplate(ctx, templateId);
    await ctx.db.patch("printableTemplates", templateId, {
      name: normalizeTemplateName(name),
      updatedAt: Date.now(),
    });
  },
});

export const duplicateTemplate = mutation({
  args: { templateId: v.id("printableTemplates"), name: v.string() },
  handler: async (ctx, { templateId, name }) => {
    const { template } = await requireTemplate(ctx, templateId);
    await assertTemplateCapacity(ctx, template.eventId);
    const { _id, _creationTime, ...copy } = template;

    return ctx.db.insert("printableTemplates", {
      ...copy,
      name: normalizeTemplateName(name),
      updatedAt: Date.now(),
    });
  },
});

export const deleteTemplate = mutation({
  args: { templateId: v.id("printableTemplates") },
  handler: async (ctx, { templateId }) => {
    const { template } = await requireTemplate(ctx, templateId);

    const uploads = await ctx.db
      .query("printableSponsorLogoUploads")
      .withIndex("by_template", (q) => q.eq("templateId", templateId))
      .take(MAX_SPONSOR_UPLOAD_RECORDS);

    await ctx.db.delete("printableTemplates", templateId);
    await Promise.all(
      uploads.map(async (upload) => {
        if (upload.pendingStorageId) await ctx.storage.delete(upload.pendingStorageId);

        await ctx.db.delete("printableSponsorLogoUploads", upload._id);
      }),
    );
    await releaseSponsorLogoStorage(
      ctx,
      template.eventId,
      template.sponsorLogos.map((logo) => logo.storageId),
    );
  },
});

export const generateSponsorUploadUrl = mutation({
  args: { templateId: v.id("printableTemplates") },
  handler: async (ctx, { templateId }) => {
    const { template, orgId } = await requireTemplate(ctx, templateId);
    const now = Date.now();

    const uploadId = await ctx.db.insert("printableSponsorLogoUploads", {
      orgId,
      eventId: template.eventId,
      templateId: template._id,
      pendingExpiresAt: pendingUploadExpiresAt(now),
      updatedAt: now,
    });

    return { uploadUrl: await ctx.storage.generateUploadUrl(), uploadId };
  },
});

export const registerSponsorLogoStorage = mutation({
  args: {
    templateId: v.id("printableTemplates"),
    storageId: v.id("_storage"),
    uploadId: v.id("printableSponsorLogoUploads"),
  },
  handler: async (ctx, { templateId, storageId, uploadId }) => {
    const { template } = await requireTemplate(ctx, templateId);
    const upload = await ctx.db.get("printableSponsorLogoUploads", uploadId);

    if (
      !upload ||
      upload.eventId !== template.eventId ||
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
    templateId: v.id("printableTemplates"),
    storageId: v.id("_storage"),
    uploadId: v.id("printableSponsorLogoUploads"),
  },
  handler: async (ctx, { templateId, storageId, uploadId }) => {
    const { template } = await requireTemplate(ctx, templateId);
    const upload = await ctx.db.get("printableSponsorLogoUploads", uploadId);

    if (
      !upload ||
      upload.eventId !== template.eventId ||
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
    templateId: v.id("printableTemplates"),
    uploadId: v.id("printableSponsorLogoUploads"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { templateId, uploadId, storageId }) => {
    const { template } = await requireTemplate(ctx, templateId);
    const upload = await ctx.db.get("printableSponsorLogoUploads", uploadId);

    if (
      !upload ||
      upload.eventId !== template.eventId ||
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
  args: { templateId: v.id("printableTemplates"), storageId: v.id("_storage") },
  handler: async (ctx, { templateId, storageId }) => {
    const { template } = await requireTemplate(ctx, templateId);

    if (!template.sponsorLogos.some((logo) => logo.storageId === storageId)) return;

    const uploads = await ctx.db
      .query("printableSponsorLogoUploads")
      .withIndex("by_template", (q) => q.eq("templateId", template._id))
      .take(LIST_LIMIT);

    await Promise.all(
      uploads
        .filter((upload) => upload.claimedStorageId === storageId)
        .map((upload) => ctx.db.delete("printableSponsorLogoUploads", upload._id)),
    );

    await ctx.db.patch("printableTemplates", template._id, {
      sponsorLogos: normalizeSponsorLogos(
        template.sponsorLogos.filter((logo) => logo.storageId !== storageId),
      ),
      updatedAt: Date.now(),
    });
    await releaseSponsorLogoStorage(ctx, template.eventId, [storageId]);
  },
});

export const reorderSponsorLogos = mutation({
  args: {
    templateId: v.id("printableTemplates"),
    storageIds: v.array(v.id("_storage")),
  },
  handler: async (ctx, { templateId, storageIds }) => {
    const { template } = await requireTemplate(ctx, templateId);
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

import { paginationOptsValidator } from "convex/server";
import { z } from "zod";
import { v, ConvexError } from "convex/values";
import { components } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "@/convex/_generated/server";
import { captureMemberAudit } from "@/convex/lib/auditLog";
import { getOrganization, requireMemberContext } from "@/convex/lib/auth";
import { richTextContentSchema } from "@/convex/lib/richText";
import { isStorageInUse } from "@/convex/lib/storageReferences";
import { brandingField } from "@/convex/tables/uploads";
import { memberMutation, memberQuery, publicQuery, zMemberMutation } from "@/convex/lib/functions";
import {
  POLICY_URL_FIELDS,
  organizationLinkInputSchema,
  publicDescriptionError,
  updateCountryArgs,
  updateOrganizationArgs,
  updateOrganizationSettingsArgs,
  updateTimeZoneArgs,
} from "@/shared/organizations";
import { validationError } from "@/convex/lib/zodMutations";
import {
  ICON_MAX_BYTES,
  IMAGE_ALLOWED_TYPES,
  imageStoragePreview,
  validateImageStorage,
} from "@/convex/lib/images";
import {
  EMPTY_IMAGE_MESSAGE,
  INVALID_IMAGE_TYPE_MESSAGE,
  imageTooLargeMessage,
} from "@/shared/image-bytes";
import { isReorderOf } from "@/convex/lib/reorder";
import {
  ORGANIZATION_LINK_LIMIT,
  LOGO_MAX_BYTES,
  PUBLIC_EVENT_EXCERPT_MAX_CHARS,
  PUBLIC_EVENT_PAGE_SIZE,
} from "@/shared/limits";
import { spotsRemaining } from "@/shared/seats";
import { richTextExcerpt } from "@/shared/rich-text-plain-text";
import { eventSchedule } from "@/shared/event-schedule";
import { orgCountry } from "@/shared/phone";
import { todayInTimeZone } from "@/shared/time-zone";
import { pendingUploadExpiresAt } from "@/convex/uploads";
import { eventImageUrl, publicEventImage } from "@/convex/lib/eventImages";

function validateIconStorage(ctx: MutationCtx, storageId: Id<"_storage">) {
  return validateImageStorage(ctx, storageId, ICON_MAX_BYTES);
}

function validateLogoStorage(ctx: MutationCtx, storageId: Id<"_storage">) {
  return validateImageStorage(ctx, storageId, LOGO_MAX_BYTES);
}

type BrandingField = Doc<"orgBrandingUploads">["field"];

async function getBrandingUpload(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  field: BrandingField,
) {
  return await ctx.db
    .query("orgBrandingUploads")
    .withIndex("by_org_and_field", (q) => q.eq("orgId", orgId).eq("field", field))
    .unique();
}

async function requirePendingBrandingStorage(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  field: BrandingField,
  storageId: Id<"_storage">,
) {
  const upload = await getBrandingUpload(ctx, orgId, field);

  if (!upload?.pendingStorageId || upload.pendingStorageId !== storageId) {
    throw new ConvexError("Branding upload is not valid for this organisation");
  }

  return upload;
}

export async function withBrandingUrls(ctx: QueryCtx, org: Doc<"organizations">) {
  const [icon, logo] = await Promise.all([
    imageStoragePreview(ctx, org.iconStorageId, `${org.name} icon`, "Organisation icon"),
    imageStoragePreview(ctx, org.logoStorageId, `${org.name} logo`, "Organisation logo"),
  ]);

  return {
    ...org,
    iconUrl: icon.url,
    logoUrl: logo.url,
    iconPreview: icon.preview,
    logoPreview: logo.preview,
  };
}

export async function toPublicOrg(ctx: QueryCtx, org: Doc<"organizations">) {
  const [icon, logo] = await Promise.all([
    imageStoragePreview(ctx, org.iconStorageId, `${org.name} icon`, "Organisation icon"),
    imageStoragePreview(ctx, org.logoStorageId, `${org.name} logo`, "Organisation logo"),
  ]);

  return {
    _id: org._id,
    name: org.name,
    timeZone: org.timeZone,
    country: orgCountry(org),
    accentColor: org.accentColor,
    publicDescription: org.publicDescription,
    termsUrl: org.termsUrl,
    privacyUrl: org.privacyUrl,
    refundPolicyUrl: org.refundPolicyUrl,
    links: org.links,
    iconUrl: icon.url,
    logoUrl: logo.url,
    iconPreview: icon.preview,
    logoPreview: logo.preview,
  };
}

export async function getIconUrl(ctx: QueryCtx, org: Doc<"organizations">) {
  return org.iconStorageId ? await ctx.storage.getUrl(org.iconStorageId) : null;
}

export const get = memberQuery({
  permission: "org:read",
  args: {},
  handler: async (ctx) => await withBrandingUrls(ctx, ctx.org),
});

export const getPublicPage = publicQuery({
  args: {},
  handler: async (ctx) => {
    const org = await ctx.db.query("organizations").first();

    if (!org) return null;

    return {
      org: await toPublicOrg(ctx, org),
    };
  },
});

function publicEventCard(event: Doc<"events">) {
  return {
    _id: event._id,
    slug: event.slug,
    name: event.name,
    ...eventSchedule(event),
    location: event.location,
    ticketPriceCents: event.ticketPriceCents,
    spotsRemaining: spotsRemaining(event),
    excerpt: richTextExcerpt(event.description, PUBLIC_EVENT_EXCERPT_MAX_CHARS),
  };
}

export const listPublicEvents = publicQuery({
  args: { paginationOpts: paginationOptsValidator, today: v.number() },
  handler: async (ctx, { paginationOpts, today }) => {
    if (paginationOpts.numItems > PUBLIC_EVENT_PAGE_SIZE) {
      throw new ConvexError(
        `Cannot load more than ${PUBLIC_EVENT_PAGE_SIZE} public events at once`,
      );
    }

    const org = await ctx.db.query("organizations").first();

    if (!org) return { page: [], isDone: true, continueCursor: "" };

    const page = await ctx.db
      .query("events")
      .withIndex("by_org_is_public_last_day_sort", (q) =>
        q.eq("orgId", org._id).eq("isPublic", true).gte("lastDaySort", today),
      )
      .order("asc")
      .paginate(paginationOpts);

    return {
      ...page,
      page: await Promise.all(
        page.page.map(async (event) =>
          Object.assign(publicEventCard(event), await publicEventImage(ctx, event)),
        ),
      ),
    };
  },
});

const EVENT_FEED_LIMIT = 50;

export const getEventFeed = publicQuery({
  args: { now: v.number() },
  handler: async (ctx, { now }) => {
    const org = await ctx.db.query("organizations").first();

    if (!org) return null;

    const today = todayInTimeZone(org.timeZone, now);

    const [events, publicOrg] = await Promise.all([
      ctx.db
        .query("events")
        .withIndex("by_org_is_public_last_day_sort", (q) =>
          q.eq("orgId", org._id).eq("isPublic", true).gte("lastDaySort", today),
        )
        .order("asc")
        .take(EVENT_FEED_LIMIT),
      toPublicOrg(ctx, org),
    ]);

    return {
      org: {
        name: publicOrg.name,
        timeZone: publicOrg.timeZone,
        description: richTextExcerpt(org.publicDescription, PUBLIC_EVENT_EXCERPT_MAX_CHARS),
        imageUrl: publicOrg.logoUrl ?? publicOrg.iconUrl,
      },
      events: await Promise.all(
        events.map(async (event) =>
          Object.assign(publicEventCard(event), {
            imageUrl: await eventImageUrl(ctx, event),
            status: event.status,
            publishedAt: event.publishedAt ?? event._creationTime,
          }),
        ),
      ),
    };
  },
});

const SITEMAP_EVENT_LIMIT = 1000;

export const getSitemap = publicQuery({
  args: {},
  handler: async (ctx) => {
    const org = await ctx.db.query("organizations").first();

    if (!org) return null;

    const events = await ctx.db
      .query("events")
      .withIndex("by_org_is_public_last_day_sort", (q) =>
        q.eq("orgId", org._id).eq("isPublic", true),
      )
      .order("desc")
      .take(SITEMAP_EVENT_LIMIT);

    return {
      updatedAt: org.updatedAt,
      events: events.map((event) => ({ slug: event.slug, updatedAt: event.updatedAt })),
    };
  },
});

export const updateBranding = zMemberMutation({
  permission: "org:manage",
  audit: { action: "Edited organisation branding", table: "organizations" },
  args: updateOrganizationArgs.extend({ publicDescription: richTextContentSchema.optional() }),
  handler: async (ctx, { publicDescription, ...rest }) => {
    const { org } = ctx;

    const patch: Partial<Doc<"organizations">> = { updatedAt: Date.now() };

    if (rest.name !== undefined) patch.name = rest.name;

    if (rest.accentColor !== undefined) patch.accentColor = rest.accentColor;

    if (publicDescription !== undefined) {
      const descriptionError = publicDescriptionError(publicDescription);

      if (descriptionError) throw validationError(["publicDescription"], descriptionError);

      patch.publicDescription = publicDescription;
    }

    for (const field of POLICY_URL_FIELDS) {
      const value = rest[field];

      if (value !== undefined) patch[field] = value ?? undefined;
    }

    const current =
      rest.iconStorageId !== undefined || rest.logoStorageId !== undefined
        ? await ctx.db.get("organizations", org._id)
        : null;

    if (rest.iconStorageId !== undefined) {
      const upload = await requirePendingBrandingStorage(ctx, org._id, "icon", rest.iconStorageId);
      await validateIconStorage(ctx, rest.iconStorageId);
      patch.iconStorageId = rest.iconStorageId;
      await ctx.db.delete("orgBrandingUploads", upload._id);
    }

    if (rest.logoStorageId !== undefined) {
      const upload = await requirePendingBrandingStorage(ctx, org._id, "logo", rest.logoStorageId);
      await validateLogoStorage(ctx, rest.logoStorageId);
      patch.logoStorageId = rest.logoStorageId;
      await ctx.db.delete("orgBrandingUploads", upload._id);
    }

    await ctx.db.patch("organizations", org._id, patch);

    if (
      rest.iconStorageId !== undefined &&
      current?.iconStorageId &&
      current.iconStorageId !== rest.iconStorageId
    ) {
      await ctx.storage.delete(current.iconStorageId);
    }

    if (
      rest.logoStorageId !== undefined &&
      current?.logoStorageId &&
      current.logoStorageId !== rest.logoStorageId
    ) {
      await ctx.storage.delete(current.logoStorageId);
    }
  },
});

export const updateTimeZone = zMemberMutation({
  permission: "org:manage",
  audit: { action: "Changed organisation time zone", table: "organizations" },
  args: updateTimeZoneArgs,
  handler: async (ctx, { timeZone }) => {
    await ctx.db.patch("organizations", ctx.org._id, { timeZone, updatedAt: Date.now() });
  },
});

export const setAllowAiAssistants = memberMutation({
  permission: "org:manage",
  sessionOnly: true,
  audit: { action: "Changed AI assistant access", table: "organizations" },
  args: { allowed: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { allowed }) => {
    await ctx.db.patch("organizations", ctx.org._id, {
      allowAiAssistants: allowed,
      updatedAt: Date.now(),
    });

    if (!allowed) await ctx.runMutation(components.betterAuth.oauthGrants.revokeAllGrants, {});

    return null;
  },
});

export const updateCountry = zMemberMutation({
  permission: "org:manage",
  audit: { action: "Changed organisation country", table: "organizations" },
  args: updateCountryArgs,
  handler: async (ctx, { country }) => {
    await ctx.db.patch("organizations", ctx.org._id, {
      country,
      phoneCountry: undefined,
      updatedAt: Date.now(),
    });
  },
});

export const backfillCountry = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const org = await getOrganization(ctx);

    if (org?.phoneCountry === undefined) return 0;

    await ctx.db.patch("organizations", org._id, {
      country: org.country ?? org.phoneCountry,
      phoneCountry: undefined,
    });

    return 1;
  },
});

function unknownOrganizationLinkIdError(
  id: string,
  currentLinks: readonly Doc<"organizations">["links"][number][],
) {
  if (currentLinks.length === 0) {
    return new ConvexError(`Unknown link id "${id}"; this Organisation has no links yet`);
  }

  const currentIds = currentLinks.map((link) => link.id).join(", ");

  return new ConvexError(`Unknown link id "${id}"; current link ids: ${currentIds}`);
}

export const updateSettings = zMemberMutation({
  permission: "org:manage",
  audit: { action: "Edited organisation settings", table: "organizations" },
  args: updateOrganizationSettingsArgs.extend({
    publicDescription: richTextContentSchema.optional(),
  }),
  returns: z.null(),
  handler: async (ctx, { publicDescription, timeZone, country, links, ...rest }) => {
    const patch: Partial<Doc<"organizations">> = { updatedAt: Date.now() };

    if (rest.name !== undefined) patch.name = rest.name;

    if (rest.accentColor !== undefined) patch.accentColor = rest.accentColor;

    if (publicDescription !== undefined) {
      const descriptionError = publicDescriptionError(publicDescription);

      if (descriptionError) throw validationError(["publicDescription"], descriptionError);

      patch.publicDescription = publicDescription;
    }

    for (const field of POLICY_URL_FIELDS) {
      const value = rest[field];

      if (value !== undefined) patch[field] = value ?? undefined;
    }

    if (timeZone !== undefined) patch.timeZone = timeZone;

    if (country !== undefined) {
      patch.country = country;
      patch.phoneCountry = undefined;
    }

    if (links !== undefined) {
      const existingIds = new Set(ctx.org.links.map((link) => link.id));
      const seenIds = new Set<string>();
      const resolvedLinks: Doc<"organizations">["links"] = [];

      for (const link of links) {
        if (link.id === undefined) {
          resolvedLinks.push({ id: crypto.randomUUID(), platform: link.platform, url: link.url });
          continue;
        }

        if (!existingIds.has(link.id)) {
          throw unknownOrganizationLinkIdError(link.id, ctx.org.links);
        }

        if (seenIds.has(link.id)) {
          throw validationError(["links"], "Organisation links must have unique ids");
        }

        seenIds.add(link.id);
        resolvedLinks.push({ id: link.id, platform: link.platform, url: link.url });
      }

      patch.links = resolvedLinks;
    }

    await ctx.db.patch("organizations", ctx.org._id, patch);

    return null;
  },
});

export const generateBrandingUploadUrl = memberMutation({
  permission: "org:manage",
  audit: false,
  args: { field: brandingField },
  handler: async (ctx, { field }) => {
    const { org } = ctx;
    const existing = await getBrandingUpload(ctx, org._id, field);

    if (existing?.pendingStorageId) {
      await ctx.storage.delete(existing.pendingStorageId);
    }

    const now = Date.now();

    const uploadId = existing
      ? (await ctx.db.patch("orgBrandingUploads", existing._id, {
          pendingStorageId: undefined,
          pendingExpiresAt: pendingUploadExpiresAt(now),
          updatedAt: now,
        }),
        existing._id)
      : await ctx.db.insert("orgBrandingUploads", {
          orgId: org._id,
          field,
          pendingExpiresAt: pendingUploadExpiresAt(now),
          updatedAt: now,
        });

    return { uploadUrl: await ctx.storage.generateUploadUrl(), uploadId };
  },
});

export const registerBrandingStorage = memberMutation({
  permission: "org:manage",
  audit: false,
  args: {
    uploadId: v.id("orgBrandingUploads"),
    field: brandingField,
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { uploadId, field, storageId }) => {
    const { org } = ctx;
    const upload = await ctx.db.get("orgBrandingUploads", uploadId);

    if (!upload || upload.orgId !== org._id || upload.field !== field) {
      throw new ConvexError("Branding upload is not valid for this organisation");
    }

    if (upload.pendingStorageId && upload.pendingStorageId !== storageId) {
      await ctx.storage.delete(upload.pendingStorageId);
    }

    const now = Date.now();
    await ctx.db.patch("orgBrandingUploads", uploadId, {
      pendingStorageId: storageId,
      pendingExpiresAt: pendingUploadExpiresAt(now),
      updatedAt: now,
    });
  },
});

export const cleanupBrandingUpload = memberMutation({
  permission: "org:manage",
  audit: false,
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    const { org } = ctx;

    if (org.iconStorageId === storageId || org.logoStorageId === storageId) return;

    const upload = await ctx.db
      .query("orgBrandingUploads")
      .withIndex("by_pending_storage", (q) => q.eq("pendingStorageId", storageId))
      .first();

    if (!upload || upload.orgId !== org._id) return;

    await ctx.storage.delete(storageId);
    await ctx.db.patch("orgBrandingUploads", upload._id, {
      pendingStorageId: undefined,
      pendingExpiresAt: undefined,
      updatedAt: Date.now(),
    });
  },
});

async function removeOrgImage(
  ctx: MutationCtx,
  org: Doc<"organizations">,
  field: "iconStorageId" | "logoStorageId",
) {
  const storageId = org[field];

  if (storageId) await ctx.storage.delete(storageId);
  await ctx.db.patch("organizations", org._id, { [field]: undefined, updatedAt: Date.now() });
}

export const commitBrandingImageStorage = internalMutation({
  args: { field: brandingField, storageId: v.id("_storage") },
  returns: v.null(),
  handler: async (ctx, { field, storageId }) => {
    const member = await requireMemberContext(ctx, "org:manage", "manage");

    const { db, commit } = captureMemberAudit(ctx, member, {
      action: field === "icon" ? "Set organisation icon" : "Set organisation logo",
      table: "organizations",
    });

    const auditedCtx = { ...ctx, db };
    const metadata = await ctx.db.system.get("_storage", storageId);

    if (!metadata) throw new ConvexError("Uploaded file not found");

    if (metadata.size === 0) throw new ConvexError(EMPTY_IMAGE_MESSAGE);

    const maxBytes = field === "icon" ? ICON_MAX_BYTES : LOGO_MAX_BYTES;
    const label = field === "icon" ? "Organisation icon" : "Organisation logo";

    if (metadata.size > maxBytes) throw new ConvexError(imageTooLargeMessage(label, maxBytes));

    if (!metadata.contentType || !IMAGE_ALLOWED_TYPES.has(metadata.contentType)) {
      throw new ConvexError(INVALID_IMAGE_TYPE_MESSAGE);
    }

    const storageField = field === "icon" ? "iconStorageId" : "logoStorageId";
    const previousStorageId = member.org[storageField];

    await db.patch("organizations", member.org._id, {
      [storageField]: storageId,
      updatedAt: Date.now(),
    });

    if (
      previousStorageId &&
      previousStorageId !== storageId &&
      !(await isStorageInUse(auditedCtx, previousStorageId))
    ) {
      await ctx.storage.delete(previousStorageId);
    }

    await commit();

    return null;
  },
});

export const removeIcon = memberMutation({
  permission: "org:manage",
  audit: { action: "Removed organisation icon", table: "organizations" },
  args: {},
  handler: async (ctx) => {
    await removeOrgImage(ctx, ctx.org, "iconStorageId");
  },
});

export const removeLogo = memberMutation({
  permission: "org:manage",
  audit: { action: "Removed organisation logo", table: "organizations" },
  args: {},
  handler: async (ctx) => {
    await removeOrgImage(ctx, ctx.org, "logoStorageId");
  },
});

export const saveOrganizationLink = zMemberMutation({
  permission: "org:manage",
  audit: { action: "Saved organisation link", table: "organizations" },
  args: z.object({ link: organizationLinkInputSchema }),
  returns: z.null(),
  handler: async (ctx, { link }) => {
    const { org } = ctx;
    const links = org.links;

    if (link.id === undefined) {
      if (links.length >= ORGANIZATION_LINK_LIMIT)
        throw validationError(
          ["link"],
          `An organisation can have up to ${ORGANIZATION_LINK_LIMIT} links`,
        );

      const created = { id: crypto.randomUUID(), platform: link.platform, url: link.url };
      await ctx.db.patch("organizations", org._id, {
        links: [...links, created],
        updatedAt: Date.now(),
      });

      return null;
    }

    if (!links.some((current) => current.id === link.id)) {
      throw unknownOrganizationLinkIdError(link.id, links);
    }

    const updated = { id: link.id, platform: link.platform, url: link.url };
    await ctx.db.patch("organizations", org._id, {
      links: links.map((current) => (current.id === updated.id ? updated : current)),
      updatedAt: Date.now(),
    });

    return null;
  },
});

export const removeOrganizationLink = zMemberMutation({
  permission: "org:manage",
  audit: { action: "Removed organisation link", table: "organizations" },
  args: z.object({ id: z.string().min(1) }),
  returns: z.null(),
  handler: async (ctx, { id }) => {
    const { org } = ctx;
    await ctx.db.patch("organizations", org._id, {
      links: org.links.filter((link) => link.id !== id),
      updatedAt: Date.now(),
    });

    return null;
  },
});

export const reorderOrganizationLinks = zMemberMutation({
  permission: "org:manage",
  audit: { action: "Reordered organisation links", table: "organizations" },
  args: z.object({ ids: z.array(z.string().min(1)).max(ORGANIZATION_LINK_LIMIT) }),
  returns: z.null(),
  handler: async (ctx, { ids }) => {
    const { org } = ctx;

    if (
      !isReorderOf(
        ids,
        org.links.map((link) => link.id),
      )
    ) {
      throw new ConvexError("The organisation links changed while you were reordering. Try again.");
    }

    const byId = new Map(org.links.map((link) => [link.id, link]));
    await ctx.db.patch("organizations", org._id, {
      links: ids.flatMap((id) => byId.get(id) ?? []),
      updatedAt: Date.now(),
    });

    return null;
  },
});

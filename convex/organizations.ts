import { paginationOptsValidator } from "convex/server";
import { z } from "zod";
import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { mutation, query } from "@/convex/_generated/server";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { brandingField, richTextContentSchema } from "@/convex/schema";
import { requireAdmin, requireAdminOrganization, requireOrganization } from "@/convex/lib/auth";
import {
  POLICY_URL_FIELDS,
  organizationLinkSchema,
  publicDescriptionError,
  updateOrganisationArgs,
  updateTimeZoneArgs,
} from "@/shared/organisations";
import { validationError, zMutation } from "@/convex/lib/zodMutations";
import { ICON_MAX_BYTES, imageStoragePreview, validateImageStorage } from "@/convex/lib/images";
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
import { pendingUploadExpiresAt } from "@/convex/uploads";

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

export const get = query({
  args: {},
  handler: async (ctx) => {
    const org = await requireOrganization(ctx);
    await requireAdmin(ctx, org._id);

    return await withBrandingUrls(ctx, org);
  },
});

// eslint-disable-next-line @convex-dev/require-access-control -- The public page returns only public branding.
export const getPublicPage = query({
  args: {},
  handler: async (ctx) => {
    const org = await ctx.db.query("organizations").first();

    if (!org) return null;

    return {
      org: await toPublicOrg(ctx, org),
    };
  },
});

async function publicEventCard(ctx: QueryCtx, event: Doc<"events">) {
  return {
    _id: event._id,
    slug: event.slug,
    name: event.name,
    ...eventSchedule(event),
    location: event.location,
    ticketPriceCents: event.ticketPriceCents,
    spotsRemaining: spotsRemaining(event),
    imageUrl: event.bannerStorageId ? await ctx.storage.getUrl(event.bannerStorageId) : null,
    excerpt: richTextExcerpt(event.description, PUBLIC_EVENT_EXCERPT_MAX_CHARS),
  };
}

// eslint-disable-next-line @convex-dev/require-access-control -- The public listing returns only public events.
export const listPublicEvents = query({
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
      page: await Promise.all(page.page.map((event) => publicEventCard(ctx, event))),
    };
  },
});

const SITEMAP_EVENT_LIMIT = 1000;

// eslint-disable-next-line @convex-dev/require-access-control -- The sitemap lists only public events.
export const getSitemap = query({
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

export const updateBranding = zMutation({
  args: updateOrganisationArgs.extend({ publicDescription: richTextContentSchema.optional() }),
  handler: async (ctx, { publicDescription, ...rest }) => {
    const org = await requireAdminOrganization(ctx);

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

export const updateTimeZone = zMutation({
  args: updateTimeZoneArgs,
  handler: async (ctx, { timeZone }) => {
    const org = await requireAdminOrganization(ctx);

    await ctx.db.patch("organizations", org._id, { timeZone, updatedAt: Date.now() });
  },
});

export const generateBrandingUploadUrl = mutation({
  args: { field: brandingField },
  handler: async (ctx, { field }) => {
    const org = await requireAdminOrganization(ctx);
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

export const registerBrandingStorage = mutation({
  args: {
    uploadId: v.id("orgBrandingUploads"),
    field: brandingField,
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { uploadId, field, storageId }) => {
    const org = await requireAdminOrganization(ctx);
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

export const cleanupBrandingUpload = mutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    const org = await requireAdminOrganization(ctx);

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

export const removeIcon = mutation({
  args: {},
  handler: async (ctx) => {
    const org = await requireAdminOrganization(ctx);
    await removeOrgImage(ctx, org, "iconStorageId");
  },
});

export const removeLogo = mutation({
  args: {},
  handler: async (ctx) => {
    const org = await requireAdminOrganization(ctx);
    await removeOrgImage(ctx, org, "logoStorageId");
  },
});

export const saveOrganizationLink = zMutation({
  args: z.object({ link: organizationLinkSchema }),
  returns: z.null(),
  handler: async (ctx, { link }) => {
    const org = await requireAdminOrganization(ctx);
    const links = org.links;
    const exists = links.some((current) => current.id === link.id);

    if (!exists && links.length >= ORGANIZATION_LINK_LIMIT)
      throw validationError(
        ["link"],
        `An organisation can have up to ${ORGANIZATION_LINK_LIMIT} links`,
      );
    await ctx.db.patch("organizations", org._id, {
      links: exists
        ? links.map((current) => (current.id === link.id ? link : current))
        : [...links, link],
      updatedAt: Date.now(),
    });

    return null;
  },
});

export const removeOrganizationLink = zMutation({
  args: z.object({ id: z.string().min(1) }),
  returns: z.null(),
  handler: async (ctx, { id }) => {
    const org = await requireAdminOrganization(ctx);
    await ctx.db.patch("organizations", org._id, {
      links: org.links.filter((link) => link.id !== id),
      updatedAt: Date.now(),
    });

    return null;
  },
});

export const reorderOrganizationLinks = zMutation({
  args: z.object({ ids: z.array(z.string().min(1)).max(ORGANIZATION_LINK_LIMIT) }),
  returns: z.null(),
  handler: async (ctx, { ids }) => {
    const org = await requireAdminOrganization(ctx);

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

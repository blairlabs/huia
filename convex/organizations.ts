import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { richTextContent, type RichTextContent } from "./schema";
import { requireAdmin, requireMembership, requireOrganization } from "./lib/auth";
import { normalizeHexColor } from "@/convex/lib/color";
import {
  ICON_MAX_BYTES,
  LOGO_MAX_BYTES,
  imageStoragePreview,
  validateImageStorage,
} from "@/convex/lib/images";
import { PUBLIC_EVENT_EXCERPT_MAX_CHARS, PUBLIC_EVENT_PAGE_SIZE } from "@/convex/lib/limits";
import { richTextExcerpt, type RichTextPlainTextNode } from "@/convex/lib/richTextPlainText";
import { pendingUploadExpiresAt } from "./uploads";

const PUBLIC_DESCRIPTION_MAX_CHARS = 500;

function richTextPlainTextLength(content: RichTextContent, max: number): number {
  let length = 0;
  function visit(node: RichTextPlainTextNode) {
    if (length > max) return;
    if (node.text !== undefined) length += node.text.length;
    for (const child of node.content ?? []) visit(child);
  }
  visit(content);
  return length;
}

function validateIconStorage(ctx: MutationCtx, storageId: Id<"_storage">) {
  return validateImageStorage(ctx, storageId, ICON_MAX_BYTES);
}

function validateLogoStorage(ctx: MutationCtx, storageId: Id<"_storage">) {
  return validateImageStorage(ctx, storageId, LOGO_MAX_BYTES);
}

/** An empty policy link hides it; anything else must be an https URL. */
function normalizePolicyUrl(value: string, label: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new ConvexError(`${label} must be a valid https URL`);
  }
  if (url.protocol !== "https:") {
    throw new ConvexError(`${label} must start with https://`);
  }
  return url.toString();
}

type BrandingField = "icon" | "logo";

async function getBrandingUpload(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  field: BrandingField,
) {
  return ctx.db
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
    throw new ConvexError("Branding upload is not valid for this club");
  }
  return upload;
}

export async function withBrandingUrls(ctx: QueryCtx, org: Doc<"organizations">) {
  const [icon, logo] = await Promise.all([
    imageStoragePreview(ctx, org.iconStorageId, `${org.name} icon`, "Club icon"),
    imageStoragePreview(ctx, org.logoStorageId, `${org.name} logo`, "Club logo"),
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
    imageStoragePreview(ctx, org.iconStorageId, `${org.name} icon`, "Club icon"),
    imageStoragePreview(ctx, org.logoStorageId, `${org.name} logo`, "Club logo"),
  ]);
  return {
    _id: org._id,
    name: org.name,
    accentColor: org.accentColor,
    publicDescription: org.publicDescription,
    termsUrl: org.termsUrl,
    privacyUrl: org.privacyUrl,
    iconUrl: icon.url,
    logoUrl: logo.url,
    iconPreview: icon.preview,
    logoPreview: logo.preview,
  };
}

export async function getIconUrl(ctx: QueryCtx, org: Doc<"organizations">) {
  return org.iconStorageId ? await ctx.storage.getUrl(org.iconStorageId) : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The club's settings, for an admin's dashboard. */
export const get = query({
  args: {},
  handler: async (ctx) => {
    const org = await requireOrganization(ctx);
    await requireMembership(ctx, org._id);
    return await withBrandingUrls(ctx, org);
  },
});

/**
 * Moves the club's public Event count when one of its Events becomes public or
 * stops being public. The club page reads the stored count instead of counting
 * rows.
 */
export async function adjustPublicEventCount(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  delta: 1 | -1,
) {
  const org = await ctx.db.get(orgId);
  if (!org) return;
  await ctx.db.patch(orgId, {
    publicEventCount: Math.max(0, org.publicEventCount + delta),
  });
}

/** The club page header: branding, description, policy links, and public count. */
export const getPublicPage = query({
  args: {},
  handler: async (ctx) => {
    const org = await ctx.db.query("organizations").first();
    if (!org) return null;
    return {
      org: await toPublicOrg(ctx, org),
      publicEventCount: org.publicEventCount,
    };
  },
});

// Card-sized projection of a public Event. The stored description stays in the
// database; the card gets a plain-text excerpt instead.
async function publicEventCard(ctx: QueryCtx, event: Doc<"events">) {
  return {
    _id: event._id,
    slug: event.slug,
    name: event.name,
    startDate: event.startDate,
    endDate: event.endDate,
    location: event.location,
    ticketPriceCents: event.ticketPriceCents,
    imageUrl: event.bannerStorageId ? await ctx.storage.getUrl(event.bannerStorageId) : null,
    excerpt: richTextExcerpt(event.description, PUBLIC_EVENT_EXCERPT_MAX_CHARS),
  };
}

/**
 * One page of the club's upcoming public Events. The index range keeps ended
 * Events out, so the page only reads what it shows. An Event's last day is
 * inclusive and stored at UTC midnight, so it stays upcoming until the next day
 * begins.
 */
export const listPublicEvents = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    if (paginationOpts.numItems > PUBLIC_EVENT_PAGE_SIZE) {
      throw new ConvexError(
        `Cannot load more than ${PUBLIC_EVENT_PAGE_SIZE} public events at once`,
      );
    }
    const org = await ctx.db.query("organizations").first();
    if (!org) return { page: [], isDone: true, continueCursor: "" };

    const page = await ctx.db
      .query("events")
      .withIndex("by_org_is_public_last_day_sort_creation_time_desc_sort", (q) =>
        q
          .eq("orgId", org._id)
          .eq("isPublic", true)
          .gt("lastDaySort", Date.now() - DAY_MS),
      )
      .order("asc")
      .paginate(paginationOpts);

    return {
      ...page,
      page: await Promise.all(page.page.map((event) => publicEventCard(ctx, event))),
    };
  },
});

export const updateBranding = mutation({
  args: {
    name: v.optional(v.string()),
    accentColor: v.optional(v.string()),
    publicDescription: v.optional(richTextContent),
    // null clears the link; undefined leaves it unchanged.
    termsUrl: v.optional(v.union(v.string(), v.null())),
    privacyUrl: v.optional(v.union(v.string(), v.null())),
    iconStorageId: v.optional(v.id("_storage")),
    logoStorageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, rest) => {
    const org = await requireOrganization(ctx);
    await requireAdmin(ctx, org._id);

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (rest.name !== undefined) {
      const name = rest.name.trim();
      if (!name) throw new ConvexError("Club name is required");
      patch.name = name;
    }
    if (rest.accentColor !== undefined) patch.accentColor = normalizeHexColor(rest.accentColor);
    if (rest.publicDescription !== undefined) {
      if (
        richTextPlainTextLength(rest.publicDescription, PUBLIC_DESCRIPTION_MAX_CHARS) >
        PUBLIC_DESCRIPTION_MAX_CHARS
      ) {
        throw new ConvexError(
          `Keep the public description under ${PUBLIC_DESCRIPTION_MAX_CHARS} characters`,
        );
      }
      patch.publicDescription = rest.publicDescription;
    }
    if (rest.termsUrl !== undefined) {
      patch.termsUrl =
        rest.termsUrl === null ? undefined : normalizePolicyUrl(rest.termsUrl, "Terms link");
    }
    if (rest.privacyUrl !== undefined) {
      patch.privacyUrl =
        rest.privacyUrl === null ? undefined : normalizePolicyUrl(rest.privacyUrl, "Privacy link");
    }

    // Replacing an image deletes the previous blob, so read the org once if
    // either image field is changing rather than per-field.
    const current =
      rest.iconStorageId !== undefined || rest.logoStorageId !== undefined
        ? await ctx.db.get(org._id)
        : null;
    if (rest.iconStorageId !== undefined) {
      const upload = await requirePendingBrandingStorage(ctx, org._id, "icon", rest.iconStorageId);
      await validateIconStorage(ctx, rest.iconStorageId);
      patch.iconStorageId = rest.iconStorageId;
      await ctx.db.delete(upload._id);
    }
    if (rest.logoStorageId !== undefined) {
      const upload = await requirePendingBrandingStorage(ctx, org._id, "logo", rest.logoStorageId);
      await validateLogoStorage(ctx, rest.logoStorageId);
      patch.logoStorageId = rest.logoStorageId;
      await ctx.db.delete(upload._id);
    }
    await ctx.db.patch(org._id, patch);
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

// Icon and logo uploads are tracked per club/field so only claimed blobs can be
// adopted in `updateBranding` or deleted in `cleanupBrandingUpload`.
export const generateBrandingUploadUrl = mutation({
  args: { field: v.union(v.literal("icon"), v.literal("logo")) },
  handler: async (ctx, { field }) => {
    const org = await requireOrganization(ctx);
    await requireAdmin(ctx, org._id);
    const existing = await getBrandingUpload(ctx, org._id, field);
    if (existing?.pendingStorageId) {
      await ctx.storage.delete(existing.pendingStorageId);
    }
    const now = Date.now();
    const uploadId = existing
      ? (await ctx.db.patch(existing._id, {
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
    field: v.union(v.literal("icon"), v.literal("logo")),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { uploadId, field, storageId }) => {
    const org = await requireOrganization(ctx);
    await requireAdmin(ctx, org._id);
    const upload = await ctx.db.get(uploadId);
    if (!upload || upload.orgId !== org._id || upload.field !== field) {
      throw new ConvexError("Branding upload is not valid for this club");
    }
    if (upload.pendingStorageId && upload.pendingStorageId !== storageId) {
      await ctx.storage.delete(upload.pendingStorageId);
    }
    const now = Date.now();
    await ctx.db.patch(uploadId, {
      pendingStorageId: storageId,
      pendingExpiresAt: pendingUploadExpiresAt(now),
      updatedAt: now,
    });
  },
});

export const cleanupBrandingUpload = mutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    const org = await requireOrganization(ctx);
    await requireAdmin(ctx, org._id);
    if (org.iconStorageId === storageId || org.logoStorageId === storageId) return;

    const uploads = await ctx.db
      .query("orgBrandingUploads")
      .withIndex("by_org", (q) => q.eq("orgId", org._id))
      .collect();
    const upload = uploads.find((row) => row.pendingStorageId === storageId);
    if (!upload) return;

    await ctx.storage.delete(storageId);
    await ctx.db.patch(upload._id, {
      pendingStorageId: undefined,
      pendingExpiresAt: undefined,
      updatedAt: Date.now(),
    });
  },
});

async function removeOrgImage(ctx: MutationCtx, field: "iconStorageId" | "logoStorageId") {
  const org = await requireOrganization(ctx);
  await requireAdmin(ctx, org._id);
  const storageId = org[field];
  if (storageId) await ctx.storage.delete(storageId);
  await ctx.db.patch(org._id, { [field]: undefined, updatedAt: Date.now() });
}

export const removeIcon = mutation({
  args: {},
  handler: async (ctx) => {
    await removeOrgImage(ctx, "iconStorageId");
  },
});

export const removeLogo = mutation({
  args: {},
  handler: async (ctx) => {
    await removeOrgImage(ctx, "logoStorageId");
  },
});

import { paginationOptsValidator } from "convex/server";
import { readSpotsRemaining } from "@/convex/lib/registrationCounts";
import { z } from "zod";
import { v, ConvexError } from "convex/values";
import * as Result from "effect/Result";
import { components } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalMutation } from "@/convex/_generated/server";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { captureMemberAudit } from "@/convex/lib/auditLog";
import { requireMemberContext } from "@/convex/lib/auth";
import { richTextContentSchema } from "@/shared/rich-text";
import { isStorageInUse } from "@/convex/lib/storageReferences";
import { brandingField } from "@/convex/tables/uploads";
import { memberMutation, memberQuery, publicQuery, zMemberMutation } from "@/convex/lib/functions";
import {
  POLICY_URL_FIELDS,
  organizationLinkInputSchema,
  organizationLinkPlatformSchema,
  publicDescriptionError,
  updateCountryArgs,
  updateOrganizationArgs,
  updateOrganizationSettingsArgs,
  updateTimeZoneArgs,
} from "@/shared/organizations";
import type { PolicyUrlField } from "@/shared/organizations";
import { validationError } from "@/convex/lib/zodMutations";
import {
  ICON_MAX_BYTES,
  IMAGE_ALLOWED_TYPES,
  imageStoragePreview,
  imageStorageRejectionMessage,
  validateImageStorage,
} from "@/convex/lib/images";
import {
  EMPTY_IMAGE_MESSAGE,
  INVALID_IMAGE_TYPE_MESSAGE,
  imageTooLargeMessage,
} from "@/shared/image-bytes";
import { reorderMismatchMessage } from "@/convex/lib/reorder";
import { emptyPage } from "@/convex/lib/tablePages";
import {
  ORGANIZATION_LINK_LIMIT,
  LOGO_MAX_BYTES,
  PUBLIC_EVENT_EXCERPT_MAX_CHARS,
  PUBLIC_EVENT_PAGE_SIZE,
} from "@/shared/limits";
import { refuseIfEditedMeanwhile } from "@/convex/lib/editedMeanwhile";
import { richTextExcerpt } from "@/shared/rich-text-plain-text";
import { eventSchedule } from "@/shared/event-schedule";
import { orgCountry } from "@/shared/phone";
import { todayInTimeZone } from "@/shared/time-zone";
import { pendingUploadExpiresAt } from "@/convex/uploads";
import { eventImageUrl, publicEventImage } from "@/convex/lib/eventImages";

async function requireValidImageStorage(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  maxBytes: number,
): Promise<void> {
  const validated = await validateImageStorage(ctx, storageId, maxBytes);

  if (Result.isFailure(validated)) {
    throw new ConvexError(imageStorageRejectionMessage(validated.failure));
  }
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

async function brandingImages(ctx: QueryCtx, org: Doc<"organizations">) {
  const [icon, logo] = await Promise.all([
    imageStoragePreview(ctx, org.iconStorageId, `${org.name} icon`, "Organisation icon"),
    imageStoragePreview(ctx, org.logoStorageId, `${org.name} logo`, "Organisation logo"),
  ]);

  return {
    iconUrl: icon.url,
    logoUrl: logo.url,
    iconPreview: icon.preview,
    logoPreview: logo.preview,
  };
}

/** Projects an organisation document into the fields a Public Event page uses, with the icon's resolved URL. */
export async function toPublicEventOrg(ctx: QueryCtx, org: Doc<"organizations">) {
  return {
    _id: org._id,
    name: org.name,
    timeZone: org.timeZone,
    accentColor: org.accentColor,
    termsUrl: org.termsUrl,
    privacyUrl: org.privacyUrl,
    refundPolicyUrl: org.refundPolicyUrl,
    links: org.links,
    iconUrl: org.iconStorageId ? await ctx.storage.getUrl(org.iconStorageId) : null,
  };
}

/** Projects an organisation document into the fields the Organisation page and its feeds use: those of `toPublicEventOrg`, the defaulted Country, the public description and the logo's resolved URL. */
export async function toPublicOrg(ctx: QueryCtx, org: Doc<"organizations">) {
  const [eventOrg, logoUrl] = await Promise.all([
    toPublicEventOrg(ctx, org),
    org.logoStorageId ? ctx.storage.getUrl(org.logoStorageId) : null,
  ]);

  return {
    ...eventOrg,
    country: orgCountry(org),
    publicDescription: org.publicDescription,
    logoUrl,
  };
}

/** Returns the current member's organisation record enriched with Branding URLs and previews. */
export const get = memberQuery({
  permission: "org:read",
  args: {},
  handler: async (ctx) => ({ ...ctx.org, ...(await brandingImages(ctx, ctx.org)) }),
});

/** Returns the public Organisation page payload without requiring authentication, or `null` if no organisation exists. */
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

async function publicEventCard(ctx: QueryCtx, event: Doc<"events">) {
  return {
    _id: event._id,
    slug: event.slug,
    name: event.name,
    ...eventSchedule(event),
    location: event.location,
    ticketPriceCents: event.ticketPriceCents,
    spotsRemaining: await readSpotsRemaining(ctx, event),
    excerpt: richTextExcerpt(event.description, PUBLIC_EVENT_EXCERPT_MAX_CHARS),
  };
}

/**
 * Paginates public non-Draft Events ending on or after the Organisation's calendar day at `now`
 * (undated Events last), ordered ascending by last day and enriched with card details and images.
 * The caller passes `now` so the query stays deterministic; it can be any instant in that day, such
 * as `publicEventsNow()`.
 *
 * @throws {ConvexError} When the page is larger than `PUBLIC_EVENT_PAGE_SIZE`, or neither `now` nor `today` is passed.
 */
export const listPublicEvents = publicQuery({
  args: {
    paginationOpts: paginationOptsValidator,
    now: v.optional(v.number()),
    /** Deprecated UTC-midnight day, used as-is without `now`. Tabs loaded before `now` replaced it still send it, and so does the old Worker on fresh requests between the Convex deploy and the Worker deploy; remove it in a later release. */
    today: v.optional(v.number()),
  },
  handler: async (ctx, { paginationOpts, now, today: legacyToday }) => {
    if (paginationOpts.numItems > PUBLIC_EVENT_PAGE_SIZE) {
      throw new ConvexError(
        `Cannot load more than ${PUBLIC_EVENT_PAGE_SIZE} public events at once`,
      );
    }

    const org = await ctx.db.query("organizations").first();

    if (!org) return emptyPage<never>();

    const today = now === undefined ? legacyToday : todayInTimeZone(org.timeZone, now);

    if (today === undefined) throw new ConvexError("Pass `now` to list public events");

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
          Object.assign(await publicEventCard(ctx, event), await publicEventImage(ctx, event)),
        ),
      ),
    };
  },
});

const EVENT_FEED_LIMIT = 50;

/** Returns the Event feed payload of up to 50 upcoming public Events and organisation metadata for RSS and JSON feeds, or `null` if no organisation exists. */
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
          Object.assign(await publicEventCard(ctx, event), {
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

/** Returns the organisation update timestamp and up to 1000 public Event slugs (latest last day first) with their update timestamps for sitemap generation, or `null` if no organisation exists. */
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

type BrandingTextArgs = Partial<
  Pick<Doc<"organizations">, "name" | "accentColor" | "publicDescription"> &
    Record<PolicyUrlField, string | null>
>;

function brandingTextPatch(args: BrandingTextArgs): Partial<Doc<"organizations">> {
  const patch: Partial<Doc<"organizations">> = { updatedAt: Date.now() };

  if (args.name !== undefined) patch.name = args.name;

  if (args.accentColor !== undefined) patch.accentColor = args.accentColor;

  if (args.publicDescription !== undefined) {
    const descriptionError = publicDescriptionError(args.publicDescription);

    if (descriptionError) throw validationError(["publicDescription"], descriptionError);

    patch.publicDescription = args.publicDescription;
  }

  for (const field of POLICY_URL_FIELDS) {
    const value = args[field];

    if (value !== undefined) patch[field] = value ?? undefined;
  }

  return patch;
}

/**
 * Updates the organisation's name, accent colour, public description, Policy links, and pending Branding image uploads, deleting replaced icon or logo files from storage.
 *
 * @throws {ConvexError} When a field is invalid, or a Branding upload is not pending or its file is missing, too large, or not an allowed image, so no audit entry is recorded.
 */
export const updateBranding = zMemberMutation({
  permission: "org:manage",
  audit: { action: "Edited organisation branding", table: "organizations" },
  args: updateOrganizationArgs.extend({ publicDescription: richTextContentSchema.optional() }),
  handler: async (ctx, args) => {
    const { org } = ctx;
    const patch = brandingTextPatch(args);

    if (args.iconStorageId !== undefined) {
      const upload = await requirePendingBrandingStorage(ctx, org._id, "icon", args.iconStorageId);
      await requireValidImageStorage(ctx, args.iconStorageId, ICON_MAX_BYTES);
      patch.iconStorageId = args.iconStorageId;
      await ctx.db.delete("orgBrandingUploads", upload._id);
    }

    if (args.logoStorageId !== undefined) {
      const upload = await requirePendingBrandingStorage(ctx, org._id, "logo", args.logoStorageId);
      await requireValidImageStorage(ctx, args.logoStorageId, LOGO_MAX_BYTES);
      patch.logoStorageId = args.logoStorageId;
      await ctx.db.delete("orgBrandingUploads", upload._id);
    }

    await ctx.db.patch("organizations", org._id, patch);

    if (
      args.iconStorageId !== undefined &&
      org.iconStorageId &&
      org.iconStorageId !== args.iconStorageId
    ) {
      await ctx.storage.delete(org.iconStorageId);
    }

    if (
      args.logoStorageId !== undefined &&
      org.logoStorageId &&
      org.logoStorageId !== args.logoStorageId
    ) {
      await ctx.storage.delete(org.logoStorageId);
    }
  },
});

/** Updates the organisation's IANA Time zone. */
export const updateTimeZone = zMemberMutation({
  permission: "org:manage",
  audit: { action: "Changed organisation time zone", table: "organizations" },
  args: updateTimeZoneArgs,
  handler: async (ctx, { timeZone }) => {
    await ctx.db.patch("organizations", ctx.org._id, { timeZone, updatedAt: Date.now() });
  },
});

/** Session-only Admin mutation that enables or disables AI assistant access and revokes all existing OAuth grants when disabled. */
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

/** Updates the organisation's default Country code. */
export const updateCountry = zMemberMutation({
  permission: "org:manage",
  audit: { action: "Changed organisation country", table: "organizations" },
  args: updateCountryArgs,
  handler: async (ctx, { country }) => {
    await ctx.db.patch("organizations", ctx.org._id, { country, updatedAt: Date.now() });
  },
});

function unknownOrganizationLinkIdError(
  id: string,
  currentLinks: readonly Doc<"organizations">["links"][number][],
) {
  if (currentLinks.length === 0) {
    return new ConvexError(`Unknown link id "${id}"; this organisation has no links yet`);
  }

  const currentIds = currentLinks.map((link) => link.id).join(", ");

  return new ConvexError(`Unknown link id "${id}"; current link ids: ${currentIds}`);
}

/** Updates general organisation settings, including Branding text, Policy links, Time zone, Country, and Organisation links. */
export const updateSettings = zMemberMutation({
  permission: "org:manage",
  audit: { action: "Edited organisation settings", table: "organizations" },
  args: updateOrganizationSettingsArgs.extend({
    publicDescription: richTextContentSchema.optional(),
  }),
  returns: z.null(),
  handler: async (ctx, { timeZone, country, links, ...rest }) => {
    const patch = brandingTextPatch(rest);

    if (timeZone !== undefined) patch.timeZone = timeZone;

    if (country !== undefined) patch.country = country;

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

/** Issues a storage upload URL for a Branding image field and records an expiring pending upload slot, replacing any prior pending upload file. */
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

/**
 * Binds an uploaded storage file to a pending Branding upload slot and deletes any previously staged file for that slot.
 *
 * @throws {ConvexError} When the upload is not valid for this organisation, or the file no longer exists or is already in use elsewhere.
 */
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

    if (
      (await ctx.db.system.get("_storage", storageId)) === null ||
      (await isStorageInUse(ctx, storageId, {
        kind: "pendingUpload",
        upload: { table: "orgBrandingUploads", id: uploadId },
      }))
    ) {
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

/** Deletes an unreferenced pending Branding upload from storage unless it is currently active as the organisation's icon or logo. */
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

/** Internal audited mutation that validates an uploaded image's size and content type, sets it as the organisation's icon or logo, and deletes the prior file if unused. */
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

/** Removes the organisation's icon and deletes its file from storage. */
export const removeIcon = memberMutation({
  permission: "org:manage",
  audit: { action: "Removed organisation icon", table: "organizations" },
  args: {},
  handler: async (ctx) => {
    await removeOrgImage(ctx, ctx.org, "iconStorageId");
  },
});

/** Removes the organisation's logo and deletes its file from storage. */
export const removeLogo = memberMutation({
  permission: "org:manage",
  audit: { action: "Removed organisation logo", table: "organizations" },
  args: {},
  handler: async (ctx) => {
    await removeOrgImage(ctx, ctx.org, "logoStorageId");
  },
});

/** Creates a new Organisation link (up to the link limit) or updates an existing Organisation link by ID. */
export const saveOrganizationLink = zMemberMutation({
  permission: "org:manage",
  audit: { action: "Saved organisation link", table: "organizations" },
  args: z.object({
    link: organizationLinkInputSchema,
    opened: z.object({ platform: organizationLinkPlatformSchema, url: z.string() }).optional(),
  }),
  returns: z.null(),
  handler: async (ctx, { link, opened }) => {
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

    const stored = links.find((current) => current.id === link.id);

    if (!stored) throw unknownOrganizationLinkIdError(link.id, links);

    refuseIfEditedMeanwhile(stored, opened, { platform: link.platform, url: link.url });

    const updated = { id: link.id, platform: link.platform, url: link.url };
    await ctx.db.patch("organizations", org._id, {
      links: links.map((current) => (current.id === updated.id ? updated : current)),
      updatedAt: Date.now(),
    });

    return null;
  },
});

/** Removes an Organisation link with the given ID from the organisation. */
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

/** Reorders the organisation's Organisation links to match the supplied complete list of link IDs. */
export const reorderOrganizationLinks = zMemberMutation({
  permission: "org:manage",
  audit: { action: "Reordered organisation links", table: "organizations" },
  args: z.object({ ids: z.array(z.string().min(1)).max(ORGANIZATION_LINK_LIMIT) }),
  returns: z.null(),
  handler: async (ctx, { ids }) => {
    const { org } = ctx;

    const mismatch = reorderMismatchMessage(
      "ids",
      "organisation link",
      ids,
      org.links.map((link) => link.id),
    );

    if (mismatch) throw new ConvexError(mismatch);

    const byId = new Map(org.links.map((link) => [link.id, link]));
    await ctx.db.patch("organizations", org._id, {
      links: ids.flatMap((id) => byId.get(id) ?? []),
      updatedAt: Date.now(),
    });

    return null;
  },
});

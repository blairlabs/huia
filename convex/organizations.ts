import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { membershipRole, membershipStatus, richTextContent, type RichTextContent } from "./schema";
import { getCurrentWorkosUserId, requireMembership, requireOwner } from "./lib/auth";
import { normalizeHexColor } from "@/convex/lib/color";
import { PUBLIC_EVENT_STATUSES } from "@/convex/lib/eventStatus";
import { imageStoragePreview, validateImageStorage } from "@/convex/lib/images";
import { LIST_LIMIT } from "@/convex/lib/limits";
import { uniqueSlug } from "@/convex/lib/slug";
import { pendingUploadExpiresAt } from "./uploads";

const ICON_MAX_BYTES = 512 * 1024;
const LOGO_MAX_BYTES = 4 * 1024 * 1024;
const PUBLIC_DESCRIPTION_MAX_CHARS = 500;

type RichTextNode = { text?: string; content?: RichTextNode[] };

function richTextPlainTextLength(content: RichTextContent, max: number): number {
  let length = 0;
  function visit(node: RichTextNode) {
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
    slug: org.slug,
    accentColor: org.accentColor,
    publicDescription: org.publicDescription,
    iconUrl: icon.url,
    logoUrl: logo.url,
    iconPreview: icon.preview,
    logoPreview: logo.preview,
  };
}

export async function getIconUrl(ctx: QueryCtx, org: Doc<"organizations">) {
  return org.iconStorageId ? await ctx.storage.getUrl(org.iconStorageId) : null;
}

// Same order as the by_org_status_start_date_sort_creation_time_desc_sort index.
function comparePublicEvents(a: Doc<"events">, b: Doc<"events">) {
  if (a.startDateSort !== b.startDateSort) return a.startDateSort - b.startDateSort;
  return a.creationTimeDescSort - b.creationTimeDescSort;
}

function uniqueOrgSlug(ctx: MutationCtx, base: string): Promise<string> {
  return uniqueSlug(base, "org", (slug) =>
    ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique(),
  );
}

export const listForCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const workosUserId = await getCurrentWorkosUserId(ctx);
    if (!workosUserId) return [];
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_workos_user", (q) => q.eq("workosUserId", workosUserId))
      .take(LIST_LIMIT);
    const active = memberships.filter((m) => m.status === "active");
    const orgs = await Promise.all(
      active.map(async (m) => {
        const org = await ctx.db.get(m.orgId);
        return org ? { ...(await withBrandingUrls(ctx, org)), role: m.role } : null;
      }),
    );
    return orgs.filter((o): o is NonNullable<typeof o> => o !== null);
  },
});

export const getById = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireMembership(ctx, orgId);
    const org = await ctx.db.get(orgId);
    return org ? withBrandingUrls(ctx, org) : null;
  },
});

export const getBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    return org ? toPublicOrg(ctx, org) : null;
  },
});

export const getPublicPage = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!org) return null;

    // Each status stream is read in page order (soonest start, then newest), so
    // the first LIST_LIMIT of the merged streams is the true first page.
    const publicEventGroups = await Promise.all(
      PUBLIC_EVENT_STATUSES.map((status) =>
        ctx.db
          .query("events")
          .withIndex("by_org_status_start_date_sort_creation_time_desc_sort", (q) =>
            q.eq("orgId", org._id).eq("status", status),
          )
          .order("asc")
          .take(LIST_LIMIT),
      ),
    );
    const publicEvents = publicEventGroups.flat().sort(comparePublicEvents).slice(0, LIST_LIMIT);

    return {
      org: await toPublicOrg(ctx, org),
      events: await Promise.all(
        publicEvents.map(async (event) => ({
          ...event,
          imageUrl: event.bannerStorageId ? await ctx.storage.getUrl(event.bannerStorageId) : null,
        })),
      ),
    };
  },
});

export const insertPending = internalMutation({
  args: { name: v.string(), workosUserId: v.string() },
  handler: async (ctx, { name, workosUserId }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_workos_id", (q) => q.eq("workosUserId", workosUserId))
      .unique();
    if (!user) throw new ConvexError("User record not found");

    const orgId = await ctx.db.insert("organizations", {
      workosOrgId: `local_${crypto.randomUUID()}`,
      name,
      slug: await uniqueOrgSlug(ctx, name),
      updatedAt: Date.now(),
    });
    await ctx.db.insert("memberships", {
      orgId,
      userId: user._id,
      workosUserId: user.workosUserId,
      workosMembershipId: `local_${crypto.randomUUID()}`,
      role: "owner",
      status: "active",
      updatedAt: Date.now(),
    });
    return orgId;
  },
});

export const finalizeWorkosProvision = internalMutation({
  args: {
    orgId: v.id("organizations"),
    workosOrgId: v.string(),
    workosMembershipId: v.string(),
  },
  handler: async (ctx, { orgId, workosOrgId, workosMembershipId }) => {
    const org = await ctx.db.get(orgId);
    if (!org) throw new ConvexError("Organisation not found");

    await ctx.db.patch(orgId, { workosOrgId, updatedAt: Date.now() });

    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .collect();
    const ownerMembership =
      memberships.find((m) => m.role === "owner") ??
      memberships.find((m) => m.workosMembershipId.startsWith("local_")) ??
      memberships[0];
    if (ownerMembership) {
      await ctx.db.patch(ownerMembership._id, {
        workosMembershipId,
        updatedAt: Date.now(),
      });
    }

    return await ctx.db.get(orgId);
  },
});

export const assertOwner = internalQuery({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOwner(ctx, orgId);
  },
});

export const getWorkosOrgId = internalQuery({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    const org = await ctx.db.get(orgId);
    if (!org) throw new ConvexError("Organisation not found");
    return org.workosOrgId;
  },
});

export const getProvisionDetails = internalQuery({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    const org = await ctx.db.get(orgId);
    if (!org) return null;

    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .collect();
    const ownerMembership =
      memberships.find((m) => m.role === "owner") ??
      memberships.find((m) => m.workosMembershipId.startsWith("local_")) ??
      memberships[0];
    if (!ownerMembership) return null;

    return {
      name: org.name,
      workosOrgId: org.workosOrgId,
      workosUserId: ownerMembership.workosUserId,
    };
  },
});

export const updateBranding = mutation({
  args: {
    orgId: v.id("organizations"),
    name: v.optional(v.string()),
    accentColor: v.optional(v.string()),
    publicDescription: v.optional(richTextContent),
    iconStorageId: v.optional(v.id("_storage")),
    logoStorageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, { orgId, ...rest }) => {
    await requireOwner(ctx, orgId);
    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (rest.name !== undefined) patch.name = rest.name;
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

    // Replacing an image deletes the previous blob, so read the org once if
    // either image field is changing rather than per-field.
    const org =
      rest.iconStorageId !== undefined || rest.logoStorageId !== undefined
        ? await ctx.db.get(orgId)
        : null;
    if (rest.iconStorageId !== undefined) {
      const upload = await requirePendingBrandingStorage(ctx, orgId, "icon", rest.iconStorageId);
      await validateIconStorage(ctx, rest.iconStorageId);
      patch.iconStorageId = rest.iconStorageId;
      await ctx.db.delete(upload._id);
    }
    if (rest.logoStorageId !== undefined) {
      const upload = await requirePendingBrandingStorage(ctx, orgId, "logo", rest.logoStorageId);
      await validateLogoStorage(ctx, rest.logoStorageId);
      patch.logoStorageId = rest.logoStorageId;
      await ctx.db.delete(upload._id);
    }
    await ctx.db.patch(orgId, patch);
    if (
      rest.iconStorageId !== undefined &&
      org?.iconStorageId &&
      org.iconStorageId !== rest.iconStorageId
    ) {
      await ctx.storage.delete(org.iconStorageId);
    }
    if (
      rest.logoStorageId !== undefined &&
      org?.logoStorageId &&
      org.logoStorageId !== rest.logoStorageId
    ) {
      await ctx.storage.delete(org.logoStorageId);
    }
  },
});

// Icon and logo uploads are tracked per org/field so only claimed blobs can be
// adopted in `updateBranding` or deleted in `cleanupBrandingUpload`.
export const generateBrandingUploadUrl = mutation({
  args: {
    orgId: v.id("organizations"),
    field: v.union(v.literal("icon"), v.literal("logo")),
  },
  handler: async (ctx, { orgId, field }) => {
    await requireOwner(ctx, orgId);
    const existing = await getBrandingUpload(ctx, orgId, field);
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
          orgId,
          field,
          pendingExpiresAt: pendingUploadExpiresAt(now),
          updatedAt: now,
        });
    return { uploadUrl: await ctx.storage.generateUploadUrl(), uploadId };
  },
});

export const registerBrandingStorage = mutation({
  args: {
    orgId: v.id("organizations"),
    uploadId: v.id("orgBrandingUploads"),
    field: v.union(v.literal("icon"), v.literal("logo")),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, { orgId, uploadId, field, storageId }) => {
    await requireOwner(ctx, orgId);
    const upload = await ctx.db.get(uploadId);
    if (!upload || upload.orgId !== orgId || upload.field !== field) {
      throw new ConvexError("Branding upload is not valid for this organisation");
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
  args: { orgId: v.id("organizations"), storageId: v.id("_storage") },
  handler: async (ctx, { orgId, storageId }) => {
    await requireOwner(ctx, orgId);
    const org = await ctx.db.get(orgId);
    if (org?.iconStorageId === storageId || org?.logoStorageId === storageId) return;

    const uploads = await ctx.db
      .query("orgBrandingUploads")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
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

async function removeOrgImage(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  field: "iconStorageId" | "logoStorageId",
) {
  await requireOwner(ctx, orgId);
  const org = await ctx.db.get(orgId);
  if (!org) throw new ConvexError("Organisation not found");
  const storageId = org[field];
  if (storageId) {
    await ctx.storage.delete(storageId);
  }
  await ctx.db.patch(orgId, { [field]: undefined, updatedAt: Date.now() });
}

export const removeIcon = mutation({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await removeOrgImage(ctx, orgId, "iconStorageId");
  },
});

export const removeLogo = mutation({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await removeOrgImage(ctx, orgId, "logoStorageId");
  },
});

export const remove = mutation({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    const org = await ctx.db.get(orgId);
    if (!org) throw new ConvexError("Organisation not found");
    await requireOwner(ctx, orgId);
    await ctx.scheduler.runAfter(0, internal.organizations.cascadeDelete, {
      orgId,
      syncWorkosOrgId: org.workosOrgId.startsWith("local_") ? undefined : org.workosOrgId,
    });
  },
});

export const upsertFromWorkos = internalMutation({
  args: {
    workosOrgId: v.string(),
    name: v.string(),
    externalId: v.optional(v.string()),
  },
  handler: async (ctx, { workosOrgId, name, externalId }) => {
    const existing = await ctx.db
      .query("organizations")
      .withIndex("by_workos_id", (q) => q.eq("workosOrgId", workosOrgId))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { name, updatedAt: Date.now() });
      return existing._id;
    }

    if (externalId) {
      const linked = await ctx.db.get(externalId as Id<"organizations">);
      if (linked) {
        await ctx.db.patch(linked._id, { workosOrgId, name, updatedAt: Date.now() });
        return linked._id;
      }
    }

    return await ctx.db.insert("organizations", {
      workosOrgId,
      name,
      slug: await uniqueOrgSlug(ctx, name),
      updatedAt: Date.now(),
    });
  },
});

// Number of child documents processed per transaction. Each invocation
// reschedules itself until the org and all of its children are gone.
const DELETE_BATCH = 100;

type OrgCascadeArgs = {
  orgId: Id<"organizations">;
  syncWorkosOrgId?: string;
};

async function rescheduleOrgCascade(ctx: MutationCtx, args: OrgCascadeArgs) {
  await ctx.scheduler.runAfter(0, internal.organizations.cascadeDelete, args);
}

async function cascadeDeleteEvents(ctx: MutationCtx, orgId: Id<"organizations">): Promise<boolean> {
  const events = await ctx.db
    .query("events")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .take(DELETE_BATCH);
  await Promise.all(
    events.map((event) =>
      ctx.scheduler.runAfter(0, internal.events.cascadeDelete, { eventId: event._id }),
    ),
  );
  return events.length === DELETE_BATCH;
}

async function deleteMembershipBatch(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
): Promise<boolean> {
  const memberships = await ctx.db
    .query("memberships")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .take(DELETE_BATCH);
  await Promise.all(memberships.map((membership) => ctx.db.delete(membership._id)));
  return memberships.length === DELETE_BATCH;
}

async function finalizeOrgDelete(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  syncWorkosOrgId?: string,
) {
  const org = await ctx.db.get(orgId);
  if (!org) return;
  if (org.iconStorageId) {
    await ctx.storage.delete(org.iconStorageId);
  }
  if (org.logoStorageId) {
    await ctx.storage.delete(org.logoStorageId);
  }
  const brandingUploads = await ctx.db
    .query("orgBrandingUploads")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .collect();
  await Promise.all(
    brandingUploads.map(async (upload) => {
      if (upload.pendingStorageId) {
        await ctx.storage.delete(upload.pendingStorageId);
      }
      await ctx.db.delete(upload._id);
    }),
  );
  await ctx.db.delete(orgId);
  if (!syncWorkosOrgId) return;
  await ctx.scheduler.runAfter(0, internal.workos.deleteOrganizationFromWorkos, {
    workosOrgId: syncWorkosOrgId,
  });
}

export const cascadeDelete = internalMutation({
  args: {
    orgId: v.id("organizations"),
    syncWorkosOrgId: v.optional(v.string()),
  },
  handler: async (ctx, { orgId, syncWorkosOrgId }) => {
    const org = await ctx.db.get(orgId);
    if (!org) return;

    const cascadeArgs = { orgId, syncWorkosOrgId };
    if (await cascadeDeleteEvents(ctx, orgId)) {
      await rescheduleOrgCascade(ctx, cascadeArgs);
      return;
    }
    if (await deleteMembershipBatch(ctx, orgId)) {
      await rescheduleOrgCascade(ctx, cascadeArgs);
      return;
    }
    await finalizeOrgDelete(ctx, orgId, syncWorkosOrgId);
  },
});

export const deleteFromWorkos = internalMutation({
  args: { workosOrgId: v.string() },
  handler: async (ctx, { workosOrgId }) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_workos_id", (q) => q.eq("workosOrgId", workosOrgId))
      .unique();
    if (!org) return;
    await ctx.scheduler.runAfter(0, internal.organizations.cascadeDelete, { orgId: org._id });
  },
});

export const upsertMembershipFromWorkos = internalMutation({
  args: {
    workosMembershipId: v.string(),
    workosOrgId: v.string(),
    workosUserId: v.string(),
    role: membershipRole,
    status: membershipStatus,
  },
  handler: async (ctx, args) => {
    const [org, user] = await Promise.all([
      ctx.db
        .query("organizations")
        .withIndex("by_workos_id", (q) => q.eq("workosOrgId", args.workosOrgId))
        .unique(),
      ctx.db
        .query("users")
        .withIndex("by_workos_id", (q) => q.eq("workosUserId", args.workosUserId))
        .unique(),
    ]);
    if (!org || !user) throw new ConvexError("Cannot mirror membership before org/user exist");

    let existing = await ctx.db
      .query("memberships")
      .withIndex("by_workos_id", (q) => q.eq("workosMembershipId", args.workosMembershipId))
      .unique();
    if (!existing) {
      existing = await ctx.db
        .query("memberships")
        .withIndex("by_org_and_workos_user", (q) =>
          q.eq("orgId", org._id).eq("workosUserId", args.workosUserId),
        )
        .unique();
    }

    const patch = {
      orgId: org._id,
      userId: user._id,
      workosUserId: args.workosUserId,
      workosMembershipId: args.workosMembershipId,
      // Local role is authoritative once a membership exists; WorkOS role
      // changes are not mirrored back into Convex.
      role: existing?.role ?? args.role,
      status: args.status,
      updatedAt: Date.now(),
    };
    if (existing) {
      await ctx.db.patch(existing._id, patch);
      return existing._id;
    }
    return await ctx.db.insert("memberships", patch);
  },
});

export const deleteMembershipFromWorkos = internalMutation({
  args: { workosMembershipId: v.string() },
  handler: async (ctx, { workosMembershipId }) => {
    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_workos_id", (q) => q.eq("workosMembershipId", workosMembershipId))
      .unique();
    if (existing) await ctx.db.delete(existing._id);
  },
});

export const setStripeAccountId = internalMutation({
  args: {
    orgId: v.id("organizations"),
    stripeAccountId: v.string(),
  },
  handler: async (ctx, { orgId, stripeAccountId }) => {
    const org = await ctx.db.get(orgId);
    // Only write when no account id is stored yet; otherwise a concurrent caller
    // already won, so return the persisted id and discard this duplicate.
    if (org?.stripeAccountId) return org.stripeAccountId;
    await ctx.db.patch(orgId, {
      stripeAccountId,
      updatedAt: Date.now(),
    });
    return stripeAccountId;
  },
});

export const updateStripeStatus = internalMutation({
  args: {
    stripeAccountId: v.string(),
    paymentsEnabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_stripe_account", (q) => q.eq("stripeAccountId", args.stripeAccountId))
      .unique();
    if (!org) return;
    await ctx.db.patch(org._id, {
      stripePaymentsEnabled: args.paymentsEnabled,
      updatedAt: Date.now(),
    });
  },
});

export const getStripeAccountId = internalQuery({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireOwner(ctx, orgId);
    const org = await ctx.db.get(orgId);
    return org?.stripeAccountId ?? null;
  },
});

export const getConnectDetails = internalQuery({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    // Resolve the contact from the authenticated caller's own owner membership,
    // not an arbitrary active member of the org.
    const ownerMembership = await requireOwner(ctx, orgId);
    const org = await ctx.db.get(orgId);
    if (!org) return null;

    const owner = await ctx.db.get(ownerMembership.userId);
    if (!owner) throw new ConvexError("Owner user not found");

    return {
      slug: org.slug,
      stripeAccountId: org.stripeAccountId,
      ownerEmail: owner.email,
    };
  },
});

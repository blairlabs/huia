import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { getCurrentUser, requireUser } from "./lib/auth";
import { ICON_MAX_BYTES, validateImageStorage } from "./lib/images";
import { isStorageInUse, type StorageReferenceExclusion } from "./lib/storageReferences";
import { applyIdentity } from "./lib/users";
import { pendingUploadExpiresAt } from "./uploads";

const NAME_MAX_CHARS = 80;

export const current = query({
  args: {},
  handler: async (ctx) => getCurrentUser(ctx),
});

/**
 * Called on every authenticated client mount. Creates the user row on first
 * sign-in (granting the first admin), and refreshes the identity-provided name
 * and photo while the person has not customized them.
 */
// Sign-in bootstrap before a users row exists: checks ctx.auth.getUserIdentity() itself.
// eslint-disable-next-line @convex-dev/require-access-control
export const ensureCurrent = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Not authenticated");
    return await applyIdentity(ctx, {
      subject: identity.subject,
      email: identity.email,
      givenName: identity.givenName,
      familyName: identity.familyName,
      pictureUrl: identity.pictureUrl,
    });
  },
});

export const updateProfile = mutation({
  args: { name: v.string() },
  handler: async (ctx, { name }) => {
    const user = await requireUser(ctx);
    const trimmed = name.trim();
    if (!trimmed) throw new ConvexError("Name is required");
    if (trimmed.length > NAME_MAX_CHARS) {
      throw new ConvexError(`Name must be ${NAME_MAX_CHARS} characters or fewer`);
    }
    await ctx.db.patch(user._id, {
      name: trimmed,
      nameCustomized: true,
      updatedAt: Date.now(),
    });
  },
});

async function getAvatarUpload(ctx: MutationCtx, userId: Id<"users">) {
  return ctx.db
    .query("userAvatarUploads")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
}

/** Deletes an avatar blob only when no committed or other pending row uses it. */
async function deleteAvatarStorageIfUnused(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  exclusion: StorageReferenceExclusion,
) {
  if (await isStorageInUse(ctx, storageId, exclusion)) return;
  await ctx.storage.delete(storageId);
}

function ownPendingUpload(uploadId: Id<"userAvatarUploads">): StorageReferenceExclusion {
  return { kind: "pendingUpload", upload: { table: "userAvatarUploads", id: uploadId } };
}

function ownAvatar(userId: Id<"users">): StorageReferenceExclusion {
  return { kind: "userAvatar", userId };
}

export const generateAvatarUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const existing = await getAvatarUpload(ctx, user._id);
    if (existing?.pendingStorageId) {
      await deleteAvatarStorageIfUnused(
        ctx,
        existing.pendingStorageId,
        ownPendingUpload(existing._id),
      );
    }
    const now = Date.now();
    const uploadId = existing
      ? (await ctx.db.patch(existing._id, {
          pendingStorageId: undefined,
          pendingExpiresAt: pendingUploadExpiresAt(now),
          updatedAt: now,
        }),
        existing._id)
      : await ctx.db.insert("userAvatarUploads", {
          userId: user._id,
          pendingExpiresAt: pendingUploadExpiresAt(now),
          updatedAt: now,
        });
    return { uploadUrl: await ctx.storage.generateUploadUrl(), uploadId };
  },
});

export const registerAvatarStorage = mutation({
  args: { uploadId: v.id("userAvatarUploads"), storageId: v.id("_storage") },
  handler: async (ctx, { uploadId, storageId }) => {
    const user = await requireUser(ctx);
    const upload = await ctx.db.get(uploadId);
    if (!upload || upload.userId !== user._id) {
      throw new ConvexError("Avatar upload is not valid for this user");
    }
    // A storage id may already belong to a banner, organisation image, sponsor logo,
    // avatar, or another pending upload. Only this row's own pending id is
    // replaceable; claiming anything else would let a later upload delete it.
    if (await isStorageInUse(ctx, storageId, ownPendingUpload(uploadId))) {
      throw new ConvexError("Avatar upload is not valid for this user");
    }
    if (upload.pendingStorageId && upload.pendingStorageId !== storageId) {
      await deleteAvatarStorageIfUnused(ctx, upload.pendingStorageId, ownPendingUpload(uploadId));
    }
    const now = Date.now();
    await ctx.db.patch(uploadId, {
      pendingStorageId: storageId,
      pendingExpiresAt: pendingUploadExpiresAt(now),
      updatedAt: now,
    });
  },
});

export const setAvatar = mutation({
  args: { uploadId: v.id("userAvatarUploads"), storageId: v.id("_storage") },
  handler: async (ctx, { uploadId, storageId }) => {
    const user = await requireUser(ctx);
    const upload = await ctx.db.get(uploadId);
    if (!upload || upload.userId !== user._id || upload.pendingStorageId !== storageId) {
      throw new ConvexError("Avatar upload is not valid for this user");
    }
    if (await isStorageInUse(ctx, storageId, ownPendingUpload(uploadId))) {
      throw new ConvexError("Avatar upload is not valid for this user");
    }
    await validateImageStorage(ctx, storageId, ICON_MAX_BYTES);
    const url = await ctx.storage.getUrl(storageId);
    if (!url) throw new ConvexError("Uploaded file not found");
    await ctx.db.patch(user._id, {
      profilePictureUrl: url,
      avatarStorageId: storageId,
      avatarCustomized: true,
      updatedAt: Date.now(),
    });
    await ctx.db.delete(uploadId);
    if (user.avatarStorageId && user.avatarStorageId !== storageId) {
      await deleteAvatarStorageIfUnused(ctx, user.avatarStorageId, ownAvatar(user._id));
    }
  },
});

export const removeAvatar = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (user.avatarStorageId) {
      await deleteAvatarStorageIfUnused(ctx, user.avatarStorageId, ownAvatar(user._id));
    }
    await ctx.db.patch(user._id, {
      profilePictureUrl: undefined,
      avatarStorageId: undefined,
      // The photo stays removed through later logins.
      avatarCustomized: true,
      updatedAt: Date.now(),
    });
  },
});

export const cleanupAvatarUpload = mutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    const user = await requireUser(ctx);
    if (user.avatarStorageId === storageId) return;

    const upload = await getAvatarUpload(ctx, user._id);
    if (!upload || upload.pendingStorageId !== storageId) return;

    await deleteAvatarStorageIfUnused(ctx, storageId, ownPendingUpload(upload._id));
    await ctx.db.patch(upload._id, {
      pendingStorageId: undefined,
      pendingExpiresAt: undefined,
      updatedAt: Date.now(),
    });
  },
});

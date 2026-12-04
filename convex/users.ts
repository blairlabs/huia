import { HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { ConvexError, v } from "convex/values";
import { components } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { getCurrentUser } from "@/convex/lib/auth";
import {
  authenticatedMutation,
  publicQuery,
  userMutation,
  zUserMutation,
} from "@/convex/lib/functions";
import {
  ICON_MAX_BYTES,
  validateImageStorageMetadata,
  validateImageStorageSignature,
} from "@/convex/lib/images";
import { isStorageInUse, type StorageReferenceExclusion } from "@/convex/lib/storageReferences";
import { applyIdentity } from "@/convex/lib/users";
import { pendingUploadExpiresAt } from "@/convex/uploads";
import { updateProfileArgs } from "@/shared/users";

const avatarUploads = new RateLimiter(components.rateLimiter, {
  avatarUploadUrl: { kind: "token bucket", rate: 10, period: HOUR, capacity: 10 },
});

export const current = publicQuery({
  args: {},
  handler: async (ctx) => await getCurrentUser(ctx, "read"),
});

export const ensureCurrent = authenticatedMutation({
  args: {},
  handler: async (ctx) => {
    const { identity } = ctx;

    return await applyIdentity(ctx, {
      subject: identity.subject,
      email: identity.email,
      name: identity.name,
      pictureUrl: identity.pictureUrl,
    });
  },
});

export const updateProfile = zUserMutation({
  audit: { action: "Edited profile", table: "users" },
  args: updateProfileArgs,
  handler: async (ctx, { name }) => {
    await ctx.db.patch("users", ctx.user._id, {
      name,
      nameCustomized: true,
      updatedAt: Date.now(),
    });
  },
});

async function getAvatarUpload(ctx: MutationCtx, userId: Id<"users">) {
  return await ctx.db
    .query("userAvatarUploads")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
}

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

export const generateAvatarUploadUrl = userMutation({
  audit: false,
  args: {},
  handler: async (ctx) => {
    const { user } = ctx;
    const minted = await avatarUploads.limit(ctx, "avatarUploadUrl", { key: user._id });

    if (!minted.ok) throw new ConvexError("Too many avatar uploads. Try again later.");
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
      ? (await ctx.db.patch("userAvatarUploads", existing._id, {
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

export const registerAvatarStorage = userMutation({
  audit: false,
  args: { uploadId: v.id("userAvatarUploads"), storageId: v.id("_storage") },
  handler: async (ctx, { uploadId, storageId }) => {
    const { user } = ctx;
    const upload = await ctx.db.get("userAvatarUploads", uploadId);

    if (!upload || upload.userId !== user._id) {
      throw new ConvexError("Avatar upload is not valid for this user");
    }

    if (await isStorageInUse(ctx, storageId, ownPendingUpload(uploadId))) {
      throw new ConvexError("Avatar upload is not valid for this user");
    }

    await validateImageStorageMetadata(ctx, storageId, ICON_MAX_BYTES);

    if (upload.pendingStorageId && upload.pendingStorageId !== storageId) {
      await deleteAvatarStorageIfUnused(ctx, upload.pendingStorageId, ownPendingUpload(uploadId));
    }

    const now = Date.now();
    await ctx.db.patch("userAvatarUploads", uploadId, {
      pendingStorageId: storageId,
      pendingExpiresAt: pendingUploadExpiresAt(now),
      updatedAt: now,
    });
  },
});

export const setAvatar = userMutation({
  audit: { action: "Set profile picture", table: "users" },
  args: { uploadId: v.id("userAvatarUploads"), storageId: v.id("_storage") },
  handler: async (ctx, { uploadId, storageId }) => {
    const { user } = ctx;
    const upload = await ctx.db.get("userAvatarUploads", uploadId);

    if (!upload || upload.userId !== user._id || upload.pendingStorageId !== storageId) {
      throw new ConvexError("Avatar upload is not valid for this user");
    }

    if (await isStorageInUse(ctx, storageId, ownPendingUpload(uploadId))) {
      throw new ConvexError("Avatar upload is not valid for this user");
    }

    await validateImageStorageSignature(ctx, storageId);
    const url = await ctx.storage.getUrl(storageId);

    if (!url) throw new ConvexError("Uploaded file not found");
    await ctx.db.patch("users", user._id, {
      profilePictureUrl: url,
      avatarStorageId: storageId,
      avatarCustomized: true,
      updatedAt: Date.now(),
    });
    await ctx.db.delete("userAvatarUploads", uploadId);

    if (user.avatarStorageId && user.avatarStorageId !== storageId) {
      await deleteAvatarStorageIfUnused(ctx, user.avatarStorageId, ownAvatar(user._id));
    }
  },
});

export const removeAvatar = userMutation({
  audit: { action: "Removed profile picture", table: "users" },
  args: {},
  handler: async (ctx) => {
    const { user } = ctx;

    if (user.avatarStorageId) {
      await deleteAvatarStorageIfUnused(ctx, user.avatarStorageId, ownAvatar(user._id));
    }

    await ctx.db.patch("users", user._id, {
      profilePictureUrl: undefined,
      avatarStorageId: undefined,
      avatarCustomized: true,
      updatedAt: Date.now(),
    });
  },
});

export const cleanupAvatarUpload = userMutation({
  audit: false,
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    const { user } = ctx;

    if (user.avatarStorageId === storageId) return;

    const upload = await getAvatarUpload(ctx, user._id);

    if (!upload || upload.pendingStorageId !== storageId) return;

    await deleteAvatarStorageIfUnused(ctx, storageId, ownPendingUpload(upload._id));
    await ctx.db.patch("userAvatarUploads", upload._id, {
      pendingStorageId: undefined,
      pendingExpiresAt: undefined,
      updatedAt: Date.now(),
    });
  },
});

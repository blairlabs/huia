import { HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { ConvexError, v } from "convex/values";
import { components } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { getCurrentUser } from "@/convex/lib/auth";
import { authenticatedMutation, publicQuery, userMutation } from "@/convex/lib/functions";
import { ICON_MAX_BYTES } from "@/convex/lib/images";
import { userSchemaMutation } from "@/convex/lib/schemaMutations";
import { isStorageInUse } from "@/convex/lib/storageReferences";
import type { StorageReferenceExclusion } from "@/convex/lib/storageReferences";
import { applyIdentity } from "@/convex/lib/users";
import { imageParseFailureMessage, parseImageBytes } from "@/shared/image-bytes";
import { updateProfileArgs } from "@/shared/users";

const avatarUploads = new RateLimiter(components.rateLimiter, {
  avatarUpload: { kind: "token bucket", rate: 10, period: HOUR, capacity: 10 },
});

/** Return the currently authenticated user document for read access, or `null` when unauthenticated or missing. */
export const current = publicQuery({
  args: {},
  handler: async (ctx) => await getCurrentUser(ctx, "read"),
});

/** Upsert the authenticated user from identity claims (preserving customised name/avatar) and ensure the Organisation and local Admin Membership exist. */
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

/** Update the current user's display name, marking `nameCustomized` so identity sync does not overwrite it. */
export const updateProfile = userSchemaMutation({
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

async function deleteAvatarStorageIfUnused(
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  exclusion: StorageReferenceExclusion,
) {
  if (await isStorageInUse(ctx, storageId, exclusion)) return;
  await ctx.storage.delete(storageId);
}

function ownAvatar(userId: Id<"users">): StorageReferenceExclusion {
  return { kind: "userAvatar", userId };
}

/**
 * Store an avatar image sent as bytes on the current user's profile and remove any unreferenced prior avatar file, in one transaction.
 *
 * @throws {ConvexError} When the user is over the upload rate limit, or the bytes are empty, larger than `ICON_MAX_BYTES` or not a WebP, PNG or JPEG image, so nothing is stored.
 */
export const uploadAvatar = userMutation({
  audit: { action: "Set profile picture", table: "users" },
  args: { bytes: v.bytes() },
  handler: async (ctx, { bytes }) => {
    const { user } = ctx;
    const allowed = await avatarUploads.limit(ctx, "avatarUpload", { key: user._id });

    if (!allowed.ok) throw new ConvexError("Too many avatar uploads. Try again later.");

    const parsed = parseImageBytes(new Uint8Array(bytes), {
      maxBytes: ICON_MAX_BYTES,
      label: "Image",
    });

    if (!parsed.ok) throw new ConvexError(imageParseFailureMessage(parsed));

    const storageId = await ctx.storage.store(
      new Blob([bytes], { type: parsed.image.contentType }),
    );

    const url = await ctx.storage.getUrl(storageId);

    if (!url) throw new ConvexError("Uploaded file not found");
    await ctx.db.patch("users", user._id, {
      profilePictureUrl: url,
      avatarStorageId: storageId,
      avatarCustomized: true,
      updatedAt: Date.now(),
    });

    if (user.avatarStorageId) {
      await deleteAvatarStorageIfUnused(ctx, user.avatarStorageId, ownAvatar(user._id));
    }
  },
});

/** Clear the current user's profile picture, delete the previous avatar file if unreferenced, and mark `avatarCustomized` so identity sync does not restore it. */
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

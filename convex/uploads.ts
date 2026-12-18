import { v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { internalMutation } from "@/convex/_generated/server";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { isStorageInUse } from "@/convex/lib/storageReferences";
import { deleteEventImageUpload } from "@/convex/lib/eventImages";

/** Lifetime in milliseconds before a staged pending upload expires and becomes eligible for sweep cleanup. */
export const PENDING_UPLOAD_TTL_MS = 60 * 60 * 1000;

/** Minimum age in milliseconds before unreferenced `_storage` files are eligible for orphaned storage sweep deletion. */
export const ORPHANED_STORAGE_GRACE_MS = 24 * 60 * 60 * 1000;
const SWEEP_BATCH = 50;

/** Compute the pending upload expiration timestamp in epoch milliseconds starting from `now` (defaults to `Date.now()`). */
export function pendingUploadExpiresAt(now = Date.now()) {
  return now + PENDING_UPLOAD_TTL_MS;
}

type UploadStagingFields = Pick<
  Doc<"badgeSponsorLogoUploads">,
  "pendingStorageId" | "pendingExpiresAt" | "claimedStorageId"
>;

/** Normalized staging lifecycle state derived from an upload row's pending and claimed storage fields. */
export type UploadStagingState =
  | { kind: "empty" }
  | {
      kind: "pending";
      storageId: Id<"_storage"> | undefined;
      expiresAt: number | undefined;
      claimedStorageId: Id<"_storage"> | undefined;
    }
  | { kind: "claimed"; storageId: Id<"_storage"> };

/** Classify an upload staging row as `"pending"`, `"claimed"`, or `"empty"` based on its pending and claimed storage fields. */
export function deriveUploadStagingState(upload: UploadStagingFields): UploadStagingState {
  if (upload.pendingStorageId !== undefined || upload.pendingExpiresAt !== undefined) {
    return {
      kind: "pending",
      storageId: upload.pendingStorageId,
      expiresAt: upload.pendingExpiresAt,
      claimedStorageId: upload.claimedStorageId,
    };
  }

  if (upload.claimedStorageId !== undefined) {
    return { kind: "claimed", storageId: upload.claimedStorageId };
  }

  return { kind: "empty" };
}

/** Policy describing how a sweep handles an expired pending upload row (`"delete-row"`, `"clear-pending"`, or `"keep-claimed"`). */
export type UploadStagingRetention = "delete-row" | "clear-pending" | "keep-claimed";

/** Concrete row action chosen for an upload row during a sweep (`"delete-row"`, `"clear-pending"`, or `"keep-row"`). */
export type UploadStagingSweepAction = Exclude<UploadStagingRetention, "keep-claimed"> | "keep-row";

/** Determine the sweep action for an upload row given its derived staging state and retention policy. */
export function uploadSweepAction(
  state: UploadStagingState,
  retention: UploadStagingRetention,
): UploadStagingSweepAction {
  if (state.kind !== "pending") return "keep-row";

  if (retention !== "keep-claimed") return retention;

  return state.claimedStorageId === undefined ? "delete-row" : "clear-pending";
}

type UploadSweepPolicy = {
  retention: UploadStagingRetention;
  isStorageCommitted: (storageId: Id<"_storage">) => boolean | Promise<boolean>;
  retainRow: () => Promise<void>;
  removeRow: () => Promise<void>;
};

async function applyUploadSweep(
  ctx: MutationCtx,
  state: UploadStagingState,
  policy: UploadSweepPolicy,
): Promise<boolean> {
  const action = uploadSweepAction(state, policy.retention);

  if (action === "keep-row") return false;

  if (state.kind === "pending" && state.storageId !== undefined) {
    const committed = await policy.isStorageCommitted(state.storageId);

    if (!committed) await ctx.storage.delete(state.storageId);
  }

  if (action === "delete-row") await policy.removeRow();
  else await policy.retainRow();

  return true;
}

function clearedPendingUpload(now: number) {
  return { pendingStorageId: undefined, pendingExpiresAt: undefined, updatedAt: now };
}

async function sweepEventImageUploads(ctx: MutationCtx, now: number) {
  const uploads = await ctx.db
    .query("eventImageUploads")
    .withIndex("by_pending_expires_at", (q) =>
      q.gt("pendingExpiresAt", 0).lt("pendingExpiresAt", now),
    )
    .take(SWEEP_BATCH);

  for (const upload of uploads) {
    const event = await ctx.db.get("events", upload.eventId);

    if (event?.imageUploadId === upload._id) {
      await ctx.db.patch("events", event._id, { imageUploadId: undefined, updatedAt: now });
    }

    await deleteEventImageUpload(ctx, upload);
  }

  return uploads.length === SWEEP_BATCH;
}

async function sweepOrgBrandingUploads(ctx: MutationCtx, now: number) {
  const uploads = await ctx.db
    .query("orgBrandingUploads")
    .withIndex("by_pending_expires_at", (q) =>
      q.gt("pendingExpiresAt", 0).lt("pendingExpiresAt", now),
    )
    .take(SWEEP_BATCH);

  for (const upload of uploads) {
    const org = await ctx.db.get("organizations", upload.orgId);

    await applyUploadSweep(ctx, deriveUploadStagingState(upload), {
      retention: "clear-pending",
      isStorageCommitted: (storageId) =>
        org?.iconStorageId === storageId || org?.logoStorageId === storageId,
      retainRow: async () => {
        await ctx.db.patch("orgBrandingUploads", upload._id, clearedPendingUpload(now));
      },
      removeRow: async () => {},
    });
  }

  return uploads.length === SWEEP_BATCH;
}

async function sweepSponsorLogoUploads(ctx: MutationCtx, now: number) {
  const uploads = await ctx.db
    .query("badgeSponsorLogoUploads")
    .withIndex("by_pending_expires_at", (q) =>
      q.gt("pendingExpiresAt", 0).lt("pendingExpiresAt", now),
    )
    .take(SWEEP_BATCH);

  for (const upload of uploads) {
    const template = await ctx.db.get("badgeTemplates", upload.templateId);

    const templateUses = (storageId: Id<"_storage"> | undefined) =>
      template?.sponsorLogos.some((logo) => logo.storageId === storageId) ?? false;

    await applyUploadSweep(ctx, deriveUploadStagingState(upload), {
      retention: "keep-claimed",
      isStorageCommitted: templateUses,
      retainRow: async () => {
        await ctx.db.patch("badgeSponsorLogoUploads", upload._id, clearedPendingUpload(now));
      },
      removeRow: async () => {
        if (templateUses(upload.pendingStorageId)) {
          await ctx.db.patch("badgeSponsorLogoUploads", upload._id, {
            ...clearedPendingUpload(now),
            claimedStorageId: upload.pendingStorageId,
          });
        } else {
          await ctx.db.delete("badgeSponsorLogoUploads", upload._id);
        }
      },
    });
  }

  return uploads.length === SWEEP_BATCH;
}

async function sweepUserAvatarUploads(ctx: MutationCtx, now: number) {
  const uploads = await ctx.db
    .query("userAvatarUploads")
    .withIndex("by_pending_expires_at", (q) =>
      q.gt("pendingExpiresAt", 0).lt("pendingExpiresAt", now),
    )
    .take(SWEEP_BATCH);

  for (const upload of uploads) {
    await applyUploadSweep(ctx, deriveUploadStagingState(upload), {
      retention: "clear-pending",
      isStorageCommitted: async (storageId) =>
        await isStorageInUse(ctx, storageId, {
          kind: "pendingUpload",
          upload: { table: "userAvatarUploads", id: upload._id },
        }),
      retainRow: async () => {
        await ctx.db.patch("userAvatarUploads", upload._id, clearedPendingUpload(now));
      },
      removeRow: async () => {},
    });
  }

  return uploads.length === SWEEP_BATCH;
}

async function sweepOrphanedStorage(ctx: MutationCtx) {
  const now = Date.now();
  const sweep = await ctx.db.query("orphanedStorageSweeps").first();
  const sweptThrough = sweep?.sweptThrough ?? 0;
  const cutoff = sweep?.pass?.cutoff ?? now - ORPHANED_STORAGE_GRACE_MS;

  if (cutoff <= sweptThrough) return false;

  const page = await ctx.db.system
    .query("_storage")
    .withIndex("by_creation_time", (q) =>
      q.gte("_creationTime", sweptThrough).lt("_creationTime", cutoff),
    )
    .paginate({ cursor: sweep?.pass?.cursor ?? null, numItems: SWEEP_BATCH });

  for (const file of page.page) {
    if (!(await isStorageInUse(ctx, file._id))) await ctx.storage.delete(file._id);
  }

  const next = page.isDone
    ? { sweptThrough: cutoff, pass: undefined }
    : { sweptThrough, pass: { cutoff, cursor: page.continueCursor } };

  if (sweep) await ctx.db.patch("orphanedStorageSweeps", sweep._id, next);
  else await ctx.db.insert("orphanedStorageSweeps", next);

  return !page.isDone;
}

/** Internal mutation that sweeps expired pending uploads across Event images, Organisation branding, user avatars, and Sponsor logos, plus orphaned `_storage` files, rescheduling itself until caught up. */
export const sweepStaleUploads = internalMutation({
  args: { now: v.optional(v.number()) },
  handler: async (ctx, { now: requestedNow }) => {
    const now = requestedNow ?? Date.now();

    const needsMore = [
      await sweepEventImageUploads(ctx, now),
      await sweepOrgBrandingUploads(ctx, now),
      await sweepUserAvatarUploads(ctx, now),
      await sweepSponsorLogoUploads(ctx, now),
      await sweepOrphanedStorage(ctx),
    ].some(Boolean);

    if (needsMore) {
      await ctx.scheduler.runAfter(0, internal.uploads.sweepStaleUploads, {});
    }
  },
});

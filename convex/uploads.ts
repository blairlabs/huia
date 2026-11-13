import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { isStorageInUse } from "./lib/storageReferences";

export const PENDING_UPLOAD_TTL_MS = 60 * 60 * 1000;
const SWEEP_BATCH = 50;

export function pendingUploadExpiresAt(now = Date.now()) {
  return now + PENDING_UPLOAD_TTL_MS;
}

type UploadStagingFields = {
  pendingStorageId?: Id<"_storage">;
  pendingExpiresAt?: number;
  claimedStorageId?: Id<"_storage">;
};

export type UploadStagingState =
  | { kind: "empty" }
  | {
      kind: "pending";
      storageId: Id<"_storage"> | undefined;
      expiresAt: number | undefined;
      claimedStorageId: Id<"_storage"> | undefined;
    }
  | { kind: "claimed"; storageId: Id<"_storage"> };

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

export type UploadStagingRetention = "delete-row" | "clear-pending" | "keep-claimed";

export type UploadStagingEvent = { type: "pending-expired"; retention: UploadStagingRetention };

export type UploadStagingSweepAction = Exclude<UploadStagingRetention, "keep-claimed"> | "keep-row";

export function transitionUploadStaging(
  state: UploadStagingState,
  event: UploadStagingEvent,
): UploadStagingSweepAction {
  if (state.kind !== "pending") return "keep-row";

  if (event.retention !== "keep-claimed") return event.retention;

  return state.claimedStorageId === undefined ? "delete-row" : "clear-pending";
}

type UploadSweepPolicy = {
  retention: UploadStagingRetention;
  isStorageCommitted: (storageId: Id<"_storage">) => boolean | Promise<boolean>;
  retainRow: () => Promise<void>;
  removeRow: () => Promise<void>;
};

async function applyUploadStagingEvent(
  ctx: MutationCtx,
  state: UploadStagingState,
  policy: UploadSweepPolicy,
): Promise<boolean> {
  const action = transitionUploadStaging(state, {
    type: "pending-expired",
    retention: policy.retention,
  });

  if (action === "keep-row") return false;

  if (state.kind === "pending" && state.storageId !== undefined) {
    const committed = await policy.isStorageCommitted(state.storageId);

    if (!committed) await ctx.storage.delete(state.storageId);
  }

  if (action === "delete-row") await policy.removeRow();
  else await policy.retainRow();

  return true;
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

    await applyUploadStagingEvent(ctx, deriveUploadStagingState(upload), {
      retention: "delete-row",
      isStorageCommitted: (storageId) => event?.bannerStorageId === storageId,
      retainRow: async () => {},
      removeRow: async () => {
        if (event?.imageUploadId === upload._id) {
          await ctx.db.patch("events", event._id, { imageUploadId: undefined, updatedAt: now });
        }

        await ctx.db.delete("eventImageUploads", upload._id);
      },
    });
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

    await applyUploadStagingEvent(ctx, deriveUploadStagingState(upload), {
      retention: "clear-pending",
      isStorageCommitted: (storageId) =>
        org?.iconStorageId === storageId || org?.logoStorageId === storageId,
      retainRow: async () => {
        await ctx.db.patch("orgBrandingUploads", upload._id, {
          pendingStorageId: undefined,
          pendingExpiresAt: undefined,
          updatedAt: now,
        });
      },
      removeRow: async () => {},
    });
  }

  return uploads.length === SWEEP_BATCH;
}

async function sweepSponsorLogoUploads(ctx: MutationCtx, now: number) {
  const uploads = await ctx.db
    .query("printableSponsorLogoUploads")
    .withIndex("by_pending_expires_at", (q) =>
      q.gt("pendingExpiresAt", 0).lt("pendingExpiresAt", now),
    )
    .take(SWEEP_BATCH);

  for (const upload of uploads) {
    const template = await ctx.db.get("printableTemplates", upload.templateId);

    await applyUploadStagingEvent(ctx, deriveUploadStagingState(upload), {
      retention: "keep-claimed",
      isStorageCommitted: (storageId) =>
        template?.sponsorLogos.some((logo) => logo.storageId === storageId) ?? false,
      retainRow: async () => {
        await ctx.db.patch("printableSponsorLogoUploads", upload._id, {
          pendingStorageId: undefined,
          pendingExpiresAt: undefined,
          updatedAt: now,
        });
      },
      removeRow: async () => {
        await ctx.db.delete("printableSponsorLogoUploads", upload._id);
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
    await applyUploadStagingEvent(ctx, deriveUploadStagingState(upload), {
      retention: "clear-pending",
      isStorageCommitted: async (storageId) =>
        await isStorageInUse(ctx, storageId, {
          kind: "pendingUpload",
          upload: { table: "userAvatarUploads", id: upload._id },
        }),
      retainRow: async () => {
        await ctx.db.patch("userAvatarUploads", upload._id, {
          pendingStorageId: undefined,
          pendingExpiresAt: undefined,
          updatedAt: now,
        });
      },
      removeRow: async () => {},
    });
  }

  return uploads.length === SWEEP_BATCH;
}

export const sweepStaleUploads = internalMutation({
  args: { now: v.optional(v.number()) },
  handler: async (ctx, { now: requestedNow }) => {
    const now = requestedNow ?? Date.now();

    const needsMore = [
      await sweepEventImageUploads(ctx, now),
      await sweepOrgBrandingUploads(ctx, now),
      await sweepUserAvatarUploads(ctx, now),
      await sweepSponsorLogoUploads(ctx, now),
    ].some(Boolean);

    if (needsMore) {
      await ctx.scheduler.runAfter(0, internal.uploads.sweepStaleUploads, {});
    }
  },
});

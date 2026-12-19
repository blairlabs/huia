/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import {
  imageStorageRejectionMessage,
  validateImageStorage,
  validateImageStorageSignature,
} from "@/convex/lib/images";
import type { ImageStorageError } from "@/convex/lib/images";
import { Match, Result } from "effect";
import { insertAdmin, insertEvent, insertOrganization } from "@/convex/test/huiaFixtures";
import {
  deriveUploadStagingState,
  ORPHANED_STORAGE_GRACE_MS,
  uploadSweepAction,
} from "@/convex/uploads";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const NOW = Date.UTC(2026, 0, 1);
const EXPIRED = NOW - 1;

async function seededStorageIds() {
  const t = convexTest(schema, modules);

  return await t.run(async (ctx) => ({
    pending: await ctx.storage.store(new Blob(["pending"])),
    claimed: await ctx.storage.store(new Blob(["claimed"])),
  }));
}

test("upload staging states derive from the pending and claimed fields", async () => {
  const storage = await seededStorageIds();

  expect(deriveUploadStagingState({})).toEqual({ kind: "empty" });
  expect(deriveUploadStagingState({ pendingExpiresAt: EXPIRED })).toEqual({
    kind: "pending",
    storageId: undefined,
    expiresAt: EXPIRED,
    claimedStorageId: undefined,
  });
  expect(deriveUploadStagingState({ claimedStorageId: storage.claimed })).toEqual({
    kind: "claimed",
    storageId: storage.claimed,
  });
});

test("sweep actions follow the retention chosen for the table", async () => {
  const storage = await seededStorageIds();

  const unclaimed = deriveUploadStagingState({
    pendingStorageId: storage.pending,
    pendingExpiresAt: EXPIRED,
  });

  const claimed = deriveUploadStagingState({
    pendingStorageId: storage.pending,
    pendingExpiresAt: EXPIRED,
    claimedStorageId: storage.claimed,
  });

  expect(uploadSweepAction(unclaimed, "delete-row")).toBe("delete-row");
  expect(uploadSweepAction(unclaimed, "clear-pending")).toBe("clear-pending");
  expect(uploadSweepAction(unclaimed, "keep-claimed")).toBe("delete-row");
  expect(uploadSweepAction(claimed, "keep-claimed")).toBe("clear-pending");
  expect(uploadSweepAction(claimed, "delete-row")).toBe("delete-row");
  expect(uploadSweepAction({ kind: "empty" }, "delete-row")).toBe("keep-row");
  expect(uploadSweepAction({ kind: "claimed", storageId: storage.claimed }, "clear-pending")).toBe(
    "keep-row",
  );
});

test("an expired event image upload is deleted with its uncommitted storage", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id });
    const pendingStorageId = await ctx.storage.store(new Blob(["event-image"]));

    const uploadId = await ctx.db.insert("eventImageUploads", {
      orgId: org._id,
      eventId: event._id,
      pendingStorageId,
      pendingExpiresAt: EXPIRED,
      updatedAt: EXPIRED,
    });

    await ctx.db.patch("events", event._id, { imageUploadId: uploadId });

    return { event, uploadId, pendingStorageId };
  });

  await t.mutation(internal.uploads.sweepStaleUploads, { now: NOW });

  const state = await t.run(async (ctx) => ({
    upload: await ctx.db.get("eventImageUploads", seeded.uploadId),
    event: await ctx.db.get("events", seeded.event._id),
    storageExists: (await ctx.storage.get(seeded.pendingStorageId)) !== null,
  }));

  expect(state.upload).toBeNull();
  expect(state.event?.imageUploadId).toBeUndefined();
  expect(state.storageExists).toBe(false);
});

test("an expired event image upload keeps storage that is the event banner", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id });
    const pendingStorageId = await ctx.storage.store(new Blob(["banner"]));

    await ctx.db.patch("events", event._id, { bannerStorageId: pendingStorageId });

    const uploadId = await ctx.db.insert("eventImageUploads", {
      orgId: org._id,
      eventId: event._id,
      pendingStorageId,
      pendingExpiresAt: EXPIRED,
      updatedAt: EXPIRED,
    });

    return { uploadId, pendingStorageId };
  });

  await t.mutation(internal.uploads.sweepStaleUploads, { now: NOW });

  const state = await t.run(async (ctx) => ({
    upload: await ctx.db.get("eventImageUploads", seeded.uploadId),
    storageExists: (await ctx.storage.get(seeded.pendingStorageId)) !== null,
  }));

  expect(state.upload).toBeNull();
  expect(state.storageExists).toBe(true);
});

test("an expired branding upload keeps its row and clears the pending fields", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const pendingStorageId = await ctx.storage.store(new Blob(["branding"]));

    const uploadId = await ctx.db.insert("orgBrandingUploads", {
      orgId: org._id,
      field: "logo",
      pendingStorageId,
      pendingExpiresAt: EXPIRED,
      updatedAt: EXPIRED,
    });

    return { uploadId, pendingStorageId };
  });

  await t.mutation(internal.uploads.sweepStaleUploads, { now: NOW });

  const state = await t.run(async (ctx) => ({
    upload: await ctx.db.get("orgBrandingUploads", seeded.uploadId),
    storageExists: (await ctx.storage.get(seeded.pendingStorageId)) !== null,
  }));

  expect(state.upload?.pendingStorageId).toBeUndefined();
  expect(state.upload?.pendingExpiresAt).toBeUndefined();
  expect(state.upload?.updatedAt).toBe(NOW);
  expect(state.storageExists).toBe(false);
});

test("an expired branding upload keeps storage that the organisation already uses", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const pendingStorageId = await ctx.storage.store(new Blob(["icon"]));

    await ctx.db.patch("organizations", org._id, { iconStorageId: pendingStorageId });

    const uploadId = await ctx.db.insert("orgBrandingUploads", {
      orgId: org._id,
      field: "icon",
      pendingStorageId,
      pendingExpiresAt: EXPIRED,
      updatedAt: EXPIRED,
    });

    return { uploadId, pendingStorageId };
  });

  await t.mutation(internal.uploads.sweepStaleUploads, { now: NOW });

  const state = await t.run(async (ctx) => ({
    upload: await ctx.db.get("orgBrandingUploads", seeded.uploadId),
    storageExists: (await ctx.storage.get(seeded.pendingStorageId)) !== null,
  }));

  expect(state.upload?.pendingStorageId).toBeUndefined();
  expect(state.storageExists).toBe(true);
});

test("an expired avatar upload keeps its row and clears the pending fields", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const pendingStorageId = await ctx.storage.store(new Blob(["avatar"]));

    const uploadId = await ctx.db.insert("userAvatarUploads", {
      userId: user._id,
      pendingStorageId,
      pendingExpiresAt: EXPIRED,
      updatedAt: EXPIRED,
    });

    return { uploadId, pendingStorageId };
  });

  await t.mutation(internal.uploads.sweepStaleUploads, { now: NOW });

  const state = await t.run(async (ctx) => ({
    upload: await ctx.db.get("userAvatarUploads", seeded.uploadId),
    storageExists: (await ctx.storage.get(seeded.pendingStorageId)) !== null,
  }));

  expect(state.upload?.pendingStorageId).toBeUndefined();
  expect(state.upload?.pendingExpiresAt).toBeUndefined();
  expect(state.upload?.updatedAt).toBe(NOW);
  expect(state.storageExists).toBe(false);
});

test("an expired avatar upload keeps storage that is the user's current avatar", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const pendingStorageId = await ctx.storage.store(new Blob(["avatar"]));

    await ctx.db.patch("users", user._id, { avatarStorageId: pendingStorageId });

    const uploadId = await ctx.db.insert("userAvatarUploads", {
      userId: user._id,
      pendingStorageId,
      pendingExpiresAt: EXPIRED,
      updatedAt: EXPIRED,
    });

    return { uploadId, pendingStorageId };
  });

  await t.mutation(internal.uploads.sweepStaleUploads, { now: NOW });

  const state = await t.run(async (ctx) => ({
    upload: await ctx.db.get("userAvatarUploads", seeded.uploadId),
    storageExists: (await ctx.storage.get(seeded.pendingStorageId)) !== null,
  }));

  expect(state.upload?.pendingStorageId).toBeUndefined();
  expect(state.storageExists).toBe(true);
});

test("an expired unclaimed sponsor logo upload is deleted with its storage", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id });
    const pendingStorageId = await ctx.storage.store(new Blob(["sponsor"]));

    const templateId = await ctx.db.insert("badgeTemplates", {
      eventId: event._id,
      paperSize: "a4",
      badge: { widthMm: 80, heightMm: 50 },
      orgLogoHeightMm: 10,
      sponsorLogoHeightMm: 8,
      showLogo: true,
      showSponsorLogos: true,
      accentEnabled: true,
      accentColorSource: "organization",
      lineGapMm: 2,
      lines: [],
      sponsorLogos: [],
      updatedAt: EXPIRED,
    });

    const uploadId = await ctx.db.insert("badgeSponsorLogoUploads", {
      orgId: org._id,
      eventId: event._id,
      templateId,
      pendingStorageId,
      pendingExpiresAt: EXPIRED,
      updatedAt: EXPIRED,
    });

    return { uploadId, pendingStorageId };
  });

  await t.mutation(internal.uploads.sweepStaleUploads, { now: NOW });

  const state = await t.run(async (ctx) => ({
    upload: await ctx.db.get("badgeSponsorLogoUploads", seeded.uploadId),
    storageExists: (await ctx.storage.get(seeded.pendingStorageId)) !== null,
  }));

  expect(state.upload).toBeNull();
  expect(state.storageExists).toBe(false);
});

test("an expired claimed sponsor logo upload keeps its row and clears the pending fields", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id });
    const claimedStorageId = await ctx.storage.store(new Blob(["claimed"]));
    const pendingStorageId = await ctx.storage.store(new Blob(["pending"]));

    const templateId = await ctx.db.insert("badgeTemplates", {
      eventId: event._id,
      paperSize: "a4",
      badge: { widthMm: 80, heightMm: 50 },
      orgLogoHeightMm: 10,
      sponsorLogoHeightMm: 8,
      showLogo: true,
      showSponsorLogos: true,
      accentEnabled: true,
      accentColorSource: "organization",
      lineGapMm: 2,
      lines: [],
      sponsorLogos: [{ storageId: claimedStorageId, order: 0 }],
      updatedAt: EXPIRED,
    });

    const uploadId = await ctx.db.insert("badgeSponsorLogoUploads", {
      orgId: org._id,
      eventId: event._id,
      templateId,
      pendingStorageId,
      pendingExpiresAt: EXPIRED,
      claimedStorageId,
      updatedAt: EXPIRED,
    });

    return { uploadId, pendingStorageId, claimedStorageId };
  });

  await t.mutation(internal.uploads.sweepStaleUploads, { now: NOW });

  const state = await t.run(async (ctx) => ({
    upload: await ctx.db.get("badgeSponsorLogoUploads", seeded.uploadId),
    pendingExists: (await ctx.storage.get(seeded.pendingStorageId)) !== null,
    claimedExists: (await ctx.storage.get(seeded.claimedStorageId)) !== null,
  }));

  expect(state.upload?.pendingStorageId).toBeUndefined();
  expect(state.upload?.pendingExpiresAt).toBeUndefined();
  expect(state.upload?.claimedStorageId).toBe(seeded.claimedStorageId);
  expect(state.pendingExists).toBe(false);
  expect(state.claimedExists).toBe(true);
});

test("a sponsor logo upload keeps storage already claimed by the template", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id });
    const pendingStorageId = await ctx.storage.store(new Blob(["sponsor"]));

    const templateId = await ctx.db.insert("badgeTemplates", {
      eventId: event._id,
      paperSize: "a4",
      badge: { widthMm: 80, heightMm: 50 },
      orgLogoHeightMm: 10,
      sponsorLogoHeightMm: 8,
      showLogo: true,
      showSponsorLogos: true,
      accentEnabled: true,
      accentColorSource: "organization",
      lineGapMm: 2,
      lines: [],
      sponsorLogos: [{ storageId: pendingStorageId, order: 0 }],
      updatedAt: EXPIRED,
    });

    const uploadId = await ctx.db.insert("badgeSponsorLogoUploads", {
      orgId: org._id,
      eventId: event._id,
      templateId,
      pendingStorageId,
      pendingExpiresAt: EXPIRED,
      updatedAt: EXPIRED,
    });

    return { uploadId, pendingStorageId };
  });

  await t.mutation(internal.uploads.sweepStaleUploads, { now: NOW });

  const state = await t.run(async (ctx) => ({
    upload: await ctx.db.get("badgeSponsorLogoUploads", seeded.uploadId),
    storageExists: (await ctx.storage.get(seeded.pendingStorageId)) !== null,
  }));

  expect(state.upload?.claimedStorageId).toBe(seeded.pendingStorageId);
  expect(state.upload?.pendingStorageId).toBeUndefined();
  expect(state.storageExists).toBe(true);

  vi.useFakeTimers();
  vi.setSystemTime(Date.now() + ORPHANED_STORAGE_GRACE_MS + 60 * 60 * 1000);
  await t.mutation(internal.uploads.sweepStaleUploads, {});

  expect(
    await t.run(async (ctx) => (await ctx.storage.get(seeded.pendingStorageId)) !== null),
  ).toBe(true);
});

test("a pending upload that has not expired is left alone", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const pendingStorageId = await ctx.storage.store(new Blob(["future"]));

    const uploadId = await ctx.db.insert("orgBrandingUploads", {
      orgId: org._id,
      field: "icon",
      pendingStorageId,
      pendingExpiresAt: NOW + 1,
      updatedAt: NOW,
    });

    return { uploadId, pendingStorageId };
  });

  await t.mutation(internal.uploads.sweepStaleUploads, { now: NOW });

  const state = await t.run(async (ctx) => ({
    upload: await ctx.db.get("orgBrandingUploads", seeded.uploadId),
    storageExists: (await ctx.storage.get(seeded.pendingStorageId)) !== null,
  }));

  expect(state.upload?.pendingStorageId).toBe(seeded.pendingStorageId);
  expect(state.storageExists).toBe(true);
});

const HOUR_MS = 60 * 60 * 1000;

afterEach(() => {
  vi.useRealTimers();
});

test("the upload sweep deletes files no record claimed once the grace period passes", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id });
    const { user } = await insertAdmin(ctx, org._id);
    const orphan = await ctx.storage.store(new Blob(["avatar upload nobody registered"]));
    const avatar = await ctx.storage.store(new Blob(["committed avatar"]));
    const banner = await ctx.storage.store(new Blob(["committed banner"]));
    const smallBanner = await ctx.storage.store(new Blob(["committed small banner"]));
    const mediumBanner = await ctx.storage.store(new Blob(["committed medium banner"]));

    const pendingBanners = await Promise.all(
      ["first", "second", "third"].map(async (slot) => await ctx.storage.store(new Blob([slot]))),
    );

    const logo = await ctx.storage.store(new Blob(["committed logo"]));
    const icon = await ctx.storage.store(new Blob(["committed icon"]));
    const pending = await ctx.storage.store(new Blob(["avatar upload still pending"]));

    await ctx.db.patch("users", user._id, { avatarStorageId: avatar });
    await ctx.db.patch("events", event._id, {
      bannerStorageId: banner,
      bannerVariants: {
        primaryWidth: 1440,
        small: { storageId: smallBanner, width: 480 },
        medium: { storageId: mediumBanner, width: 960 },
      },
    });
    await ctx.db.insert("eventImageUploads", {
      orgId: org._id,
      eventId: event._id,
      widths: [480, 960, 1440],
      pendingStorageId: pendingBanners[0],
      pendingSecondStorageId: pendingBanners[1],
      pendingThirdStorageId: pendingBanners[2],
      pendingExpiresAt: NOW + 2 * ORPHANED_STORAGE_GRACE_MS,
      updatedAt: NOW,
    });
    await ctx.db.patch("organizations", org._id, { logoStorageId: logo, iconStorageId: icon });
    await ctx.db.insert("userAvatarUploads", {
      userId: user._id,
      pendingStorageId: pending,
      pendingExpiresAt: NOW + 2 * ORPHANED_STORAGE_GRACE_MS,
      updatedAt: NOW,
    });

    return {
      orphan,
      kept: [avatar, banner, smallBanner, mediumBanner, logo, icon, pending, ...pendingBanners],
    };
  });

  const stored = async (ids: Id<"_storage">[]) =>
    await t.run(
      async (ctx) =>
        await Promise.all(
          ids.map(async (id) => (await ctx.db.system.get("_storage", id)) !== null),
        ),
    );

  vi.setSystemTime(NOW + 2 * HOUR_MS);
  await t.mutation(internal.uploads.sweepStaleUploads, {});
  expect(await stored([seeded.orphan])).toEqual([true]);

  const later = await t.run(async (ctx) => await ctx.storage.store(new Blob(["later orphan"])));

  vi.setSystemTime(NOW + ORPHANED_STORAGE_GRACE_MS + HOUR_MS);
  await t.mutation(internal.uploads.sweepStaleUploads, {});
  expect(await stored([seeded.orphan, later])).toEqual([false, true]);
  expect(await stored(seeded.kept)).toEqual(seeded.kept.map(() => true));

  vi.setSystemTime(NOW + ORPHANED_STORAGE_GRACE_MS + 3 * HOUR_MS);
  await t.mutation(internal.uploads.sweepStaleUploads, {});
  expect(await stored([later])).toEqual([false]);
  expect(await stored(seeded.kept)).toEqual(seeded.kept.map(() => true));
});

test("the orphaned file sweep reaches files past a full batch of live ones", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const live = [];

    for (let index = 0; index < 51; index += 1) {
      const storageId = await ctx.storage.store(new Blob([`banner ${index}`]));
      const event = await insertEvent(ctx, { orgId: org._id });

      await ctx.db.patch("events", event._id, { bannerStorageId: storageId });
      live.push(storageId);
    }

    return { live, orphan: await ctx.storage.store(new Blob(["orphan after the batch"])) };
  });

  vi.setSystemTime(NOW + ORPHANED_STORAGE_GRACE_MS + HOUR_MS);
  await t.mutation(internal.uploads.sweepStaleUploads, {});
  await t.mutation(internal.uploads.sweepStaleUploads, {});

  const remaining = await t.run(async (ctx) => ({
    orphan: await ctx.db.system.get("_storage", seeded.orphan),
    live: await Promise.all(seeded.live.map(async (id) => await ctx.db.system.get("_storage", id))),
  }));

  expect(remaining.orphan).toBeNull();
  expect(remaining.live.every((file) => file !== null)).toBe(true);
});

test("a signed-in user can mint 10 avatar upload URLs at once, then one every six minutes", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const nonMember = t.withIdentity({ subject: "non-member" });

  await nonMember.mutation(api.users.ensureCurrent, {});

  for (let minted = 0; minted < 10; minted += 1) {
    await nonMember.mutation(api.users.generateAvatarUploadUrl, {});
  }

  await expect(nonMember.mutation(api.users.generateAvatarUploadUrl, {})).rejects.toThrow(
    "Too many avatar uploads",
  );

  vi.advanceTimersByTime(6 * 60 * 1000);
  await nonMember.mutation(api.users.generateAvatarUploadUrl, {});
  await expect(nonMember.mutation(api.users.generateAvatarUploadUrl, {})).rejects.toThrow(
    "Too many avatar uploads",
  );
});

test("an avatar upload that isn't a small image can't be registered to keep it alive", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const nonMember = t.withIdentity({ subject: "non-member" });

  await nonMember.mutation(api.users.ensureCurrent, {});

  const { uploadId } = await nonMember.mutation(api.users.generateAvatarUploadUrl, {});

  const notAnImage = await t.run(
    async (ctx) => await ctx.storage.store(new Blob(["x".repeat(589_824)], { type: "text/plain" })),
  );

  await expect(
    nonMember.mutation(api.users.registerAvatarStorage, { uploadId, storageId: notAnImage }),
  ).rejects.toThrow("Image must be under");

  const upload = await t.run(async (ctx) => await ctx.db.get("userAvatarUploads", uploadId));

  expect(upload?.pendingStorageId).toBeUndefined();

  expect(
    await t.run(async (ctx) => (await ctx.db.system.get("_storage", notAnImage)) !== null),
  ).toBe(true);
});

const PNG_BYTES = new Uint8Array(3000);

PNG_BYTES.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function imageRejection(result: Result.Result<void, ImageStorageError>) {
  return Result.match(result, {
    onSuccess: () => null,
    onFailure: (error) => ({
      ...Match.valueTags(error, {
        ImageStorageRejectedError: (rejected) => ({ reason: rejected.reason, maxBytes: null }),
        ImageTooLargeError: (tooLarge) => ({
          reason: tooLarge.reason,
          maxBytes: tooLarge.maxBytes,
        }),
      }),
      operation: error.operation,
      storageId: error.storageId,
      refusal: imageStorageRejectionMessage(error),
    }),
  });
}

test("rejected image uploads come back as typed failures and are left for the sweep", async () => {
  const t = convexTest(schema, modules);

  const outcome = await t.run(async (ctx) => {
    const png = await ctx.storage.store(new Blob([PNG_BYTES], { type: "image/png" }));
    const text = await ctx.storage.store(new Blob(["not an image"], { type: "text/plain" }));
    const fakePng = await ctx.storage.store(new Blob(["not an image"], { type: "image/png" }));
    const gone = await ctx.storage.store(new Blob([PNG_BYTES], { type: "image/png" }));

    await ctx.storage.delete(gone);

    return {
      ids: { png, text, fakePng, gone },
      valid: imageRejection(await validateImageStorage(ctx, png, 4096)),
      tooLarge: imageRejection(await validateImageStorage(ctx, png, 2048)),
      wrongType: imageRejection(await validateImageStorage(ctx, text, 1024)),
      wrongBytes: imageRejection(await validateImageStorageSignature(ctx, fakePng)),
      missing: imageRejection(await validateImageStorage(ctx, gone, 1024)),
      kept: await Promise.all(
        [png, text, fakePng].map(async (id) => (await ctx.db.system.get("_storage", id)) !== null),
      ),
    };
  });

  expect(outcome.valid).toBeNull();
  expect(outcome.tooLarge).toEqual({
    reason: "SizeLimitExceeded",
    maxBytes: 2048,
    operation: "validateImageStorage",
    storageId: outcome.ids.png,
    refusal: "Image must be under 2 KB",
  });
  expect(outcome.wrongType).toEqual({
    reason: "TypeNotAllowed",
    maxBytes: null,
    operation: "validateImageStorage",
    storageId: outcome.ids.text,
    refusal: "File must be a WebP, PNG, or JPEG image",
  });
  expect(outcome.wrongBytes).toEqual({
    reason: "SignatureMismatch",
    maxBytes: null,
    operation: "validateImageStorageSignature",
    storageId: outcome.ids.fakePng,
    refusal: "File must be a WebP, PNG, or JPEG image",
  });
  expect(outcome.missing).toEqual({
    reason: "FileNotFound",
    maxBytes: null,
    operation: "validateImageStorage",
    storageId: outcome.ids.gone,
    refusal: "Uploaded file not found",
  });
  expect(outcome.kept).toEqual([true, true, true]);
});

test("a missing image upload tells the operator to upload the file again, not to change its type", async () => {
  const t = convexTest(schema, modules);

  const diagnostic = await t.run(async (ctx) => {
    const gone = await ctx.storage.store(new Blob([PNG_BYTES], { type: "image/png" }));

    await ctx.storage.delete(gone);

    const missing = await validateImageStorage(ctx, gone, 1024);

    return Result.isFailure(missing) ? { gone, message: missing.failure.message } : null;
  });

  expect(diagnostic?.message).toBe(
    `The uploaded image ${diagnostic?.gone} was rejected (FileNotFound): it is no longer in storage. Upload the image again.`,
  );
});

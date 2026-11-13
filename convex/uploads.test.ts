/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { internal } from "./_generated/api";
import schema from "./schema";
import { insertAdmin, insertEvent, insertOrganization } from "./test/lecternFixtures";
import { deriveUploadStagingState, transitionUploadStaging } from "./uploads";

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

  expect(
    transitionUploadStaging(unclaimed, { type: "pending-expired", retention: "delete-row" }),
  ).toBe("delete-row");
  expect(
    transitionUploadStaging(unclaimed, { type: "pending-expired", retention: "clear-pending" }),
  ).toBe("clear-pending");
  expect(
    transitionUploadStaging(unclaimed, { type: "pending-expired", retention: "keep-claimed" }),
  ).toBe("delete-row");
  expect(
    transitionUploadStaging(claimed, { type: "pending-expired", retention: "keep-claimed" }),
  ).toBe("clear-pending");
  expect(
    transitionUploadStaging(claimed, { type: "pending-expired", retention: "delete-row" }),
  ).toBe("delete-row");
  expect(
    transitionUploadStaging(
      { kind: "empty" },
      { type: "pending-expired", retention: "delete-row" },
    ),
  ).toBe("keep-row");
  expect(
    transitionUploadStaging(
      { kind: "claimed", storageId: storage.claimed },
      { type: "pending-expired", retention: "clear-pending" },
    ),
  ).toBe("keep-row");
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

    const templateId = await ctx.db.insert("printableTemplates", {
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

    const uploadId = await ctx.db.insert("printableSponsorLogoUploads", {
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
    upload: await ctx.db.get("printableSponsorLogoUploads", seeded.uploadId),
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

    const templateId = await ctx.db.insert("printableTemplates", {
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

    const uploadId = await ctx.db.insert("printableSponsorLogoUploads", {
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
    upload: await ctx.db.get("printableSponsorLogoUploads", seeded.uploadId),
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

    const templateId = await ctx.db.insert("printableTemplates", {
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

    const uploadId = await ctx.db.insert("printableSponsorLogoUploads", {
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
    upload: await ctx.db.get("printableSponsorLogoUploads", seeded.uploadId),
    storageExists: (await ctx.storage.get(seeded.pendingStorageId)) !== null,
  }));

  expect(state.upload).toBeNull();
  expect(state.storageExists).toBe(true);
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

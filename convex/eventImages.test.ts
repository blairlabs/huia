/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
} from "@/convex/test/huiaFixtures.testHelper";
import { EVENT_IMAGE_MAX_BYTES } from "@/shared/limits";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
const image = api.events.images;
const WIDTHS = [480, 960, 1000];

async function seedEventImage() {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id });
    const { user } = await insertAdmin(ctx, org._id);
    const original = await ctx.storage.store(new Blob(["legacy"], { type: "image/png" }));
    await ctx.db.patch("events", event._id, { bannerStorageId: original });

    return { event, user, original };
  });

  const asAdmin = t.withIdentity({ subject: seeded.user.subject });
  const eventId = seeded.event._id;

  async function prepare(widths: number[] | null = WIDTHS) {
    const { uploadId, uploadUrls } = await asAdmin.mutation(image.generateImageUploadUrl, {
      eventId,
      widths,
    });

    expect(uploadUrls).toHaveLength(widths?.length ?? 1);

    return { eventId, uploadId };
  }

  async function register(
    upload: Awaited<ReturnType<typeof prepare>>,
    blob = new Blob(["webp"], { type: "image/webp" }),
  ) {
    const storageId = await t.run(async (ctx) => await ctx.storage.store(blob));
    await asAdmin.mutation(image.registerImageStorage, { ...upload, storageId });

    return storageId;
  }

  const eventPage = async () =>
    await t.query(api.events.queries.getPublic, { eventSlug: seeded.event.slug });

  const cards = async () =>
    await t.query(api.organizations.listPublicEvents, {
      today: 0,
      paginationOpts: { cursor: null, numItems: 1 },
    });

  const hasStorage = async (id: Id<"_storage">) =>
    await t.run(async (ctx) => Boolean(await ctx.storage.get(id)));

  return {
    t,
    asAdmin,
    eventId,
    original: seeded.original,
    prepare,
    register,
    eventPage,
    cards,
    hasStorage,
  };
}

test("legacy image URLs still reach the public banner and card without a srcset", async () => {
  const seeded = await seedEventImage();
  const imageUrl = await seeded.t.run(async (ctx) => await ctx.storage.getUrl(seeded.original));

  expect(imageUrl).toBeTruthy();
  expect((await seeded.eventPage())?.event).toMatchObject({ imageUrl, imageSrcSet: null });
  expect((await seeded.cards()).page).toMatchObject([{ imageUrl, imageSrcSet: null }]);
});

test("publishing exposes all widths together and keeps the largest as the single-image URL", async () => {
  const seeded = await seedEventImage();
  const upload = await seeded.prepare();
  const small = await seeded.register(upload);
  await expect(seeded.asAdmin.mutation(image.setImage, upload)).rejects.toThrow("incomplete");
  expect((await seeded.eventPage())?.event.imageSrcSet).toBeNull();
  const medium = await seeded.register(upload);
  const primary = await seeded.register(upload);

  const [smallUrl, mediumUrl, imageUrl] = await seeded.t.run(
    async (ctx) =>
      await Promise.all([small, medium, primary].map(async (id) => await ctx.storage.getUrl(id))),
  );

  await seeded.asAdmin.mutation(image.setImage, upload);
  await seeded.asAdmin.mutation(image.cleanupImageUpload, upload);

  const projection = {
    imageUrl,
    imageSrcSet: `${smallUrl} 480w, ${mediumUrl} 960w, ${imageUrl} 1000w`,
  };

  expect((await seeded.eventPage())?.event).toMatchObject(projection);
  expect((await seeded.cards()).page).toMatchObject([projection]);
  expect(await seeded.hasStorage(seeded.original)).toBe(false);
  expect(await seeded.hasStorage(primary)).toBe(true);
});

test("the compatibility upload replaces responsive storage with one original and no descriptors", async () => {
  const seeded = await seedEventImage();
  const responsive = await seeded.prepare([480, 960]);
  const small = await seeded.register(responsive);
  const primary = await seeded.register(responsive);

  await seeded.asAdmin.mutation(image.setImage, responsive);

  const upload = await seeded.prepare(null);
  const original = await seeded.register(upload, new Blob(["png"], { type: "image/png" }));
  const imageUrl = await seeded.t.run(async (ctx) => await ctx.storage.getUrl(original));

  await seeded.asAdmin.mutation(image.setImage, upload);

  expect((await seeded.eventPage())?.event).toMatchObject({ imageUrl, imageSrcSet: null });
  expect((await seeded.cards()).page).toMatchObject([{ imageUrl, imageSrcSet: null }]);
  expect(await Promise.all([small, primary].map(seeded.hasStorage))).toEqual([false, false]);
});

test.each([
  { type: "image/png", bytes: 1, error: "must be a WebP" },
  { type: "image/webp", bytes: 0, error: "The image is empty" },
  { type: "image/webp", bytes: EVENT_IMAGE_MAX_BYTES, error: "under 4 MB" },
])(
  "a rejected image bundle can be cleaned up without replacing the banner ($bytes bytes, $type)",
  async ({ type, bytes, error }) => {
    const seeded = await seedEventImage();
    const upload = await seeded.prepare([480, 500]);
    const small = await seeded.register(upload);
    const invalid = await seeded.register(upload, new Blob([new Uint8Array(bytes)], { type }));

    await expect(seeded.asAdmin.mutation(image.setImage, upload)).rejects.toThrow(error);
    await seeded.asAdmin.mutation(image.cleanupImageUpload, upload);

    expect(await seeded.hasStorage(small)).toBe(false);
    expect(await seeded.hasStorage(invalid)).toBe(false);
    expect(await seeded.hasStorage(seeded.original)).toBe(true);
    expect((await seeded.eventPage())?.event.imageSrcSet).toBeNull();
  },
);

test("an image whose stored file is gone asks for a new upload, not a different image", async () => {
  const seeded = await seedEventImage();
  const upload = await seeded.prepare(null);
  const stored = await seeded.register(upload);

  await seeded.t.run(async (ctx) => await ctx.storage.delete(stored));

  await expect(seeded.asAdmin.mutation(image.setImage, upload)).rejects.toThrow(
    "Uploaded file not found. Upload the image again.",
  );
});

test("a superseded attempt cannot register or publish, and expiry clears all staged files", async () => {
  const seeded = await seedEventImage();
  const first = await seeded.prepare();
  const firstStorage = await seeded.register(first);

  await expect(
    seeded.asAdmin.mutation(image.generateImageUploadUrl, {
      eventId: seeded.eventId,
      widths: [480, 480],
    }),
  ).rejects.toThrow("sizes");
  expect(await seeded.hasStorage(firstStorage)).toBe(true);
  const second = await seeded.prepare();

  const staged = [
    await seeded.register(second),
    await seeded.register(second),
    await seeded.register(second),
  ];

  expect(await seeded.hasStorage(firstStorage)).toBe(false);
  await expect(
    seeded.asAdmin.mutation(image.registerImageStorage, { ...first, storageId: itemAt(staged, 0) }),
  ).rejects.toThrow("not valid");
  await expect(seeded.asAdmin.mutation(image.setImage, first)).rejects.toThrow("not valid");
  await seeded.asAdmin.mutation(image.cleanupImageUpload, first);
  expect(await Promise.all(staged.map(seeded.hasStorage))).toEqual([true, true, true]);

  const upload = await seeded.t.run(
    async (ctx) => await ctx.db.get("eventImageUploads", second.uploadId),
  );

  const expiresAt = upload?.pendingExpiresAt;

  if (expiresAt === undefined) throw new Error("Expected the staged upload to have an expiry");

  await seeded.t.mutation(internal.uploads.sweepStaleUploads, { now: expiresAt - 1 });
  expect(await Promise.all(staged.map(seeded.hasStorage))).toEqual([true, true, true]);

  await seeded.t.mutation(internal.uploads.sweepStaleUploads, { now: expiresAt });
  expect(await Promise.all(staged.map(seeded.hasStorage))).toEqual([false, false, false]);
  expect(await seeded.hasStorage(seeded.original)).toBe(true);
});

test("the duplicate keeps every width after removal; deleting the last reference frees the bundle", async () => {
  const seeded = await seedEventImage();
  const upload = await seeded.prepare();

  const storageIds = [
    await seeded.register(upload),
    await seeded.register(upload),
    await seeded.register(upload),
  ];

  await seeded.asAdmin.mutation(image.setImage, upload);

  const duplicate = await seeded.asAdmin.mutation(api.events.edit.duplicate, {
    eventId: seeded.eventId,
    name: "Copy",
  });

  await seeded.asAdmin.mutation(image.removeImage, { eventId: seeded.eventId });

  expect((await seeded.eventPage())?.event).toMatchObject({ imageUrl: null, imageSrcSet: null });
  expect(await Promise.all(storageIds.map(seeded.hasStorage))).toEqual([true, true, true]);
  const duplicateState = await seeded.t.run(async (ctx) => await ctx.db.get("events", duplicate));
  expect(duplicateState?.bannerVariants).toEqual({
    small: { width: 480, storageId: storageIds[0] },
    medium: { width: 960, storageId: storageIds[1] },
    primaryWidth: 1000,
  });

  await seeded.t.mutation(internal.events.lifecycle.cascadeDelete, { eventId: duplicate });

  expect(await Promise.all(storageIds.map(seeded.hasStorage))).toEqual([false, false, false]);
});

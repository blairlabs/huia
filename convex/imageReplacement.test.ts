/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import {
  insertAdmin,
  insertEvent,
  insertMember,
  insertOrganization,
} from "@/convex/test/huiaFixtures.testHelper";
import { TINY_JPEG, TINY_PNG } from "@/shared/image-test-fixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const INVALID_IMAGE_ERROR = "Use a WebP, PNG or JPEG image.";

test.each(["icon", "logo"] as const)(
  "a mismatched organisation %s replacement keeps the existing image and its storage",
  async (field) => {
    const t = convexTest(schema, modules);

    const seeded = await t.run(async (ctx) => {
      const org = await insertOrganization(ctx);
      const { user } = await insertAdmin(ctx, org._id);
      const original = await ctx.storage.store(new Blob([TINY_PNG], { type: "image/png" }));
      await ctx.db.patch(
        "organizations",
        org._id,
        field === "icon" ? { iconStorageId: original } : { logoStorageId: original },
      );

      return { orgId: org._id, subject: user.subject, original };
    });

    const asAdmin = t.withIdentity({ subject: seeded.subject });

    const { uploadId } = await asAdmin.mutation(api.organizations.generateBrandingUploadUrl, {
      field,
    });

    const replacement = await t.run(
      async (ctx) => await ctx.storage.store(new Blob([TINY_JPEG], { type: "image/png" })),
    );

    await asAdmin.mutation(api.organizations.registerBrandingStorage, {
      uploadId,
      field,
      storageId: replacement,
    });

    await expect(
      asAdmin.mutation(
        api.organizations.updateBranding,
        field === "icon" ? { iconStorageId: replacement } : { logoStorageId: replacement },
      ),
    ).rejects.toThrow(INVALID_IMAGE_ERROR);

    const state = await t.run(async (ctx) => {
      const org = await ctx.db.get("organizations", seeded.orgId);

      return {
        storedId: field === "icon" ? org?.iconStorageId : org?.logoStorageId,
        originalExists: Boolean(await ctx.storage.get(seeded.original)),
      };
    });

    expect(state.storedId).toBe(seeded.original);
    expect(state.originalExists).toBe(true);
  },
);

test.each(["icon", "logo"] as const)(
  "a new organisation %s replaces the existing image and deletes its file",
  async (field) => {
    const t = convexTest(schema, modules);
    const storageField = field === "icon" ? "iconStorageId" : "logoStorageId";

    const seeded = await t.run(async (ctx) => {
      const org = await insertOrganization(ctx);
      const { user } = await insertAdmin(ctx, org._id);
      const original = await ctx.storage.store(new Blob([TINY_PNG], { type: "image/png" }));
      const replacement = await ctx.storage.store(new Blob([TINY_JPEG], { type: "image/jpeg" }));
      await ctx.db.patch("organizations", org._id, { [storageField]: original });

      return { orgId: org._id, subject: user.subject, original, replacement };
    });

    const asAdmin = t.withIdentity({ subject: seeded.subject });

    const { uploadId } = await asAdmin.mutation(api.organizations.generateBrandingUploadUrl, {
      field,
    });

    await asAdmin.mutation(api.organizations.registerBrandingStorage, {
      uploadId,
      field,
      storageId: seeded.replacement,
    });
    await asAdmin.mutation(api.organizations.updateBranding, {
      [storageField]: seeded.replacement,
    });

    const state = await t.run(async (ctx) => ({
      storedId: (await ctx.db.get("organizations", seeded.orgId))?.[storageField],
      originalExists: Boolean(await ctx.storage.get(seeded.original)),
      replacementExists: Boolean(await ctx.storage.get(seeded.replacement)),
    }));

    expect(state).toEqual({
      storedId: seeded.replacement,
      originalExists: false,
      replacementExists: true,
    });
  },
);

async function seedUserWithAvatar(t: ReturnType<typeof convexTest>) {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const original = await ctx.storage.store(new Blob([TINY_PNG], { type: "image/png" }));
    await ctx.db.patch("users", user._id, {
      avatarStorageId: original,
      profilePictureUrl: "https://example.test/avatar.png",
    });

    return { userId: user._id, subject: user.subject, original };
  });
}

test("a new profile picture replaces the existing image and deletes its file", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const seeded = await seedUserWithAvatar(t);

  await t
    .withIdentity({ subject: seeded.subject })
    .mutation(api.users.uploadAvatar, { bytes: TINY_JPEG.slice().buffer });

  const state = await t.run(async (ctx) => {
    const user = await ctx.db.get("users", seeded.userId);
    const stored = user?.avatarStorageId ? await ctx.storage.get(user.avatarStorageId) : null;

    return {
      avatarStorageId: user?.avatarStorageId,
      profilePictureUrl: user?.profilePictureUrl,
      storedUrl: user?.avatarStorageId ? await ctx.storage.getUrl(user.avatarStorageId) : null,
      storedType: stored?.type,
      originalExists: Boolean(await ctx.storage.get(seeded.original)),
    };
  });

  expect(state.avatarStorageId).not.toBe(seeded.original);
  expect(state.storedUrl).toEqual(expect.any(String));
  expect(state.profilePictureUrl).toBe(state.storedUrl);
  expect(state.storedType).toBe("image/jpeg");
  expect(state.originalExists).toBe(false);
});

test("bytes that are not an image cannot replace the profile picture, and nothing is stored", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const seeded = await seedUserWithAvatar(t);

  await expect(
    t.withIdentity({ subject: seeded.subject }).mutation(api.users.uploadAvatar, {
      bytes: new TextEncoder().encode("<svg></svg>").buffer,
    }),
  ).rejects.toThrow(INVALID_IMAGE_ERROR);

  const state = await t.run(async (ctx) => ({
    avatarStorageId: (await ctx.db.get("users", seeded.userId))?.avatarStorageId,
    files: (await ctx.db.system.query("_storage").collect()).map((file) => file._id),
  }));

  expect(state.avatarStorageId).toBe(seeded.original);
  expect(state.files).toEqual([seeded.original]);
});

test("a mismatched sponsor logo replacement keeps the existing logo and its storage", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: org._id });
    const { user } = await insertAdmin(ctx, org._id);
    const original = await ctx.storage.store(new Blob([TINY_PNG], { type: "image/png" }));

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
      sponsorLogos: [{ storageId: original, order: 0 }],
      updatedAt: Date.now(),
    });

    return { eventId: event._id, templateId, subject: user.subject, original };
  });

  const asAdmin = t.withIdentity({ subject: seeded.subject });

  const { uploadId } = await asAdmin.mutation(api.badges.generateSponsorUploadUrl, {
    eventId: seeded.eventId,
  });

  const replacement = await t.run(
    async (ctx) => await ctx.storage.store(new Blob([TINY_JPEG], { type: "image/png" })),
  );

  await asAdmin.mutation(api.badges.registerSponsorLogoStorage, {
    eventId: seeded.eventId,
    storageId: replacement,
    uploadId,
  });

  await expect(
    asAdmin.mutation(api.badges.addSponsorLogo, {
      eventId: seeded.eventId,
      storageId: replacement,
      uploadId,
    }),
  ).rejects.toThrow(INVALID_IMAGE_ERROR);

  const state = await t.run(async (ctx) => {
    const template = await ctx.db.get("badgeTemplates", seeded.templateId);

    return {
      sponsorLogos: template?.sponsorLogos,
      originalExists: Boolean(await ctx.storage.get(seeded.original)),
    };
  });

  expect(state.sponsorLogos).toEqual([{ storageId: seeded.original, order: 0 }]);
  expect(state.originalExists).toBe(true);
});

test.each(["new upload URL", "cleanup"] as const)(
  "an admin cannot stage another user's avatar as branding and delete it with a %s",
  async (trigger) => {
    const t = convexTest(schema, modules);

    const seeded = await t.run(async (ctx) => {
      const org = await insertOrganization(ctx);
      const { user: admin } = await insertAdmin(ctx, org._id);
      const { user: member } = await insertMember(ctx, org._id, "helper");
      const avatar = await ctx.storage.store(new Blob([TINY_PNG], { type: "image/png" }));
      await ctx.db.patch("users", member._id, { avatarStorageId: avatar });

      return { subject: admin.subject, avatar };
    });

    const asAdmin = t.withIdentity({ subject: seeded.subject });

    const { uploadId } = await asAdmin.mutation(api.organizations.generateBrandingUploadUrl, {
      field: "logo",
    });

    await expect(
      asAdmin.mutation(api.organizations.registerBrandingStorage, {
        uploadId,
        field: "logo",
        storageId: seeded.avatar,
      }),
    ).rejects.toThrow("Branding upload is not valid for this organisation");

    await (trigger === "cleanup"
      ? asAdmin.mutation(api.organizations.cleanupBrandingUpload, { storageId: seeded.avatar })
      : asAdmin.mutation(api.organizations.generateBrandingUploadUrl, { field: "logo" }));

    const avatarExists = await t.run(
      async (ctx) => (await ctx.storage.get(seeded.avatar)) !== null,
    );

    expect(avatarExists).toBe(true);
  },
);

test("an admin cannot stage an event banner as a sponsor logo and delete it with cleanup", async () => {
  const t = convexTest(schema, modules);

  const seeded = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const banner = await ctx.storage.store(new Blob([TINY_PNG], { type: "image/png" }));
    const event = await insertEvent(ctx, { orgId: org._id });
    await ctx.db.patch("events", event._id, { bannerStorageId: banner });

    await ctx.db.insert("badgeTemplates", {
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
      updatedAt: Date.now(),
    });

    return { eventId: event._id, subject: user.subject, banner };
  });

  const asAdmin = t.withIdentity({ subject: seeded.subject });

  const { uploadId } = await asAdmin.mutation(api.badges.generateSponsorUploadUrl, {
    eventId: seeded.eventId,
  });

  await expect(
    asAdmin.mutation(api.badges.registerSponsorLogoStorage, {
      eventId: seeded.eventId,
      storageId: seeded.banner,
      uploadId,
    }),
  ).rejects.toThrow("Sponsor logo upload is not valid for this template");

  await asAdmin.mutation(api.badges.cleanupSponsorLogoUpload, {
    eventId: seeded.eventId,
    uploadId,
    storageId: seeded.banner,
  });

  const bannerExists = await t.run(async (ctx) => (await ctx.storage.get(seeded.banner)) !== null);

  expect(bannerExists).toBe(true);
});

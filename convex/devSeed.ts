import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id, TableNames } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { insertEvent } from "./events";
import { badgeConfigSchema, normalizeBadgeConfig } from "./lib/badge_config";
import { setTicketCheckedIn } from "./lib/checkIn";
import { normalizeHexColor } from "./lib/color";
import { seedEvents, type SeedCampaign, type SeedEvent } from "./lib/devSeedEvents";
import {
  seedInvitations,
  seedMemberships,
  seedOrgs,
  seedStripeAccountId,
  seedUsers,
  type SeedImage,
  type SeedOrgKey,
  type SeedUserKey,
} from "./lib/devSeedFixtures";
import { renderSeedImagePng } from "./lib/devSeedImages";
import { isLocalDeployment } from "./lib/localMode";
import { incrementFieldAnswerCountsFromValues } from "./lib/participantFieldAnswerCounts";
import {
  buildFieldValuesFromFields,
  insertRegistrationWithTicket,
  validateAttendee,
} from "./lib/registrations";
import { slugify } from "./lib/slug";
import schema from "./schema";

// Local development data. Run through `pnpm db:seed` and `pnpm db:reset`
// (scripts/db.ts). Every function here refuses to run on a cloud deployment.
// The dataset itself is data in lib/devSeedFixtures.ts and lib/devSeedEvents.ts;
// this module only interprets it, through the helpers the app uses.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MINUTE_MS = 60 * 1000;
const CLEAR_BATCH = 200;
const APP_TABLES = Object.keys(schema.tables) as TableNames[];

// Pixel sizes of generated images: square icon, wide logo, 16:9 event image.
const IMAGE_SIZES = {
  icon: [256, 256],
  logo: [800, 200],
  cover: [960, 540],
} as const;

type ImageIds = Record<string, Id<"_storage">>;

function assertLocalDeployment() {
  if (!isLocalDeployment()) {
    throw new ConvexError("Dev seed functions only run on a local Convex backend");
  }
}

function utcMidnightInDays(days: number): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) + days * DAY_MS;
}

function richText(paragraphs: readonly string[]) {
  return {
    type: "doc" as const,
    content: paragraphs.map((text) => ({
      type: "paragraph",
      content: [{ type: "text", text }],
    })),
  };
}

/** Every generated image the dataset uses, keyed for `ImageIds`. */
function imageSpecs(): { key: string; image: SeedImage; size: readonly [number, number] }[] {
  const orgImages = Object.entries(seedOrgs).flatMap(([org, { branding }]) => [
    { key: `org-${org}-icon`, image: branding.icon, size: IMAGE_SIZES.icon },
    { key: `org-${org}-logo`, image: branding.logo, size: IMAGE_SIZES.logo },
  ]);
  const eventImages = seedEvents.flatMap((event) =>
    event.cover ? [{ key: `event-${event.key}`, image: event.cover, size: IMAGE_SIZES.cover }] : [],
  );
  return [...orgImages, ...eventImages];
}

async function findSeedOwner(ctx: QueryCtx) {
  return ctx.db
    .query("users")
    .withIndex("by_workos_id", (q) => q.eq("workosUserId", seedUsers.olivia.workosUserId))
    .unique();
}

type SeededIds = {
  users: Record<SeedUserKey, Id<"users">>;
  orgs: Record<SeedOrgKey, Id<"organizations">>;
  /** Each org's owner membership, used as the Organiser for Check-ins. */
  ownerMemberships: Record<SeedOrgKey, Doc<"memberships">>;
};

// Users, orgs, and memberships go through the same internal mutations the
// WorkOS webhook uses, so seeded rows hold the same invariants as real ones.
async function seedPeople(ctx: MutationCtx): Promise<SeededIds> {
  const users = {} as SeededIds["users"];
  for (const [key, user] of Object.entries(seedUsers)) {
    users[key as SeedUserKey] = await ctx.runMutation(internal.users.upsertFromWorkos, user);
  }

  const orgs = {} as SeededIds["orgs"];
  for (const [key, org] of Object.entries(seedOrgs)) {
    orgs[key as SeedOrgKey] = await ctx.runMutation(internal.organizations.upsertFromWorkos, {
      workosOrgId: org.workosOrgId,
      name: org.name,
    });
  }

  const ownerMemberships = {} as SeededIds["ownerMemberships"];
  for (const membership of seedMemberships) {
    await ctx.runMutation(internal.organizations.upsertMembershipFromWorkos, {
      workosMembershipId: membership.workosMembershipId,
      workosOrgId: seedOrgs[membership.org].workosOrgId,
      workosUserId: seedUsers[membership.user].workosUserId,
      role: membership.role,
      status: "active",
    });
    if (membership.role !== "owner") continue;
    const row = await ctx.db
      .query("memberships")
      .withIndex("by_workos_id", (q) => q.eq("workosMembershipId", membership.workosMembershipId))
      .unique();
    if (!row) throw new ConvexError(`Seed membership ${membership.workosMembershipId} missing`);
    ownerMemberships[membership.org] = row;
  }

  for (const invitation of seedInvitations) {
    await ctx.runMutation(internal.users.upsertFromWorkos, {
      workosUserId: invitation.workosUserId,
      email: invitation.email,
    });
    await ctx.runMutation(internal.organizations.upsertMembershipFromWorkos, {
      workosMembershipId: invitation.workosMembershipId,
      workosOrgId: seedOrgs[invitation.org].workosOrgId,
      workosUserId: invitation.workosUserId,
      role: "member",
      status: "pending",
    });
  }

  return { users, orgs, ownerMemberships };
}

// Links each `stripeConnected` org to the account the Stripe emulator seeds
// for it, already payments-enabled, through the mutations Connect uses.
async function linkStripeAccounts(ctx: MutationCtx, orgs: SeededIds["orgs"]) {
  for (const [key, org] of Object.entries(seedOrgs)) {
    if (!org.stripeConnected) continue;
    const stripeAccountId = seedStripeAccountId(key as SeedOrgKey);
    await ctx.runMutation(internal.organizations.setStripeAccountId, {
      orgId: orgs[key as SeedOrgKey],
      stripeAccountId,
    });
    await ctx.runMutation(internal.organizations.updateStripeStatus, {
      stripeAccountId,
      paymentsEnabled: true,
    });
  }
}

async function applyBranding(ctx: MutationCtx, orgs: SeededIds["orgs"], images: ImageIds) {
  for (const [key, { branding }] of Object.entries(seedOrgs)) {
    await ctx.db.patch(orgs[key as SeedOrgKey], {
      accentColor: normalizeHexColor(branding.accentColor),
      publicDescription: richText([branding.publicDescription]),
      iconStorageId: images[`org-${key}-icon`],
      logoStorageId: images[`org-${key}-logo`],
      updatedAt: Date.now(),
    });
  }
}

async function insertFields(ctx: MutationCtx, eventId: Id<"events">, fixture: SeedEvent) {
  const fields: Doc<"participantFields">[] = [];
  for (const [order, field] of (fixture.fields ?? []).entries()) {
    // Keys must match what participantFields.create derives, or templates break.
    if (slugify(field.label) !== field.key) {
      throw new ConvexError(`Seed field key ${field.key} should be ${slugify(field.label)}`);
    }
    const fieldId = await ctx.db.insert("participantFields", {
      eventId,
      ...field,
      order,
      answerCount: 0,
      updatedAt: Date.now(),
    });
    const doc = await ctx.db.get(fieldId);
    if (doc) fields.push(doc);
  }
  return fields;
}

type SeededRegistration = { registrationId: Id<"registrations">; email: string };

// Registrations skip confirmation email; counters are maintained here the
// way confirmRegistration does, then Check-ins go through the shared helper.
async function insertRegistrations(
  ctx: MutationCtx,
  event: Doc<"events">,
  fields: Doc<"participantFields">[],
  fixture: SeedEvent,
  organiser: Doc<"memberships">,
): Promise<SeededRegistration[]> {
  const fieldIdByKey = new Map(fields.map((field) => [field.key, field._id]));
  const seeded: SeededRegistration[] = [];
  const checkIns: { registrationId: Id<"registrations">; at: number }[] = [];

  for (const registration of fixture.registrations ?? []) {
    const { name, email } = validateAttendee(registration.name, registration.email);
    const answers = Object.fromEntries(
      Object.entries(registration.answers ?? {}).map(([key, value]) => {
        const fieldId = fieldIdByKey.get(key);
        if (!fieldId) throw new ConvexError(`Seed answer for unknown field ${key}`);
        return [fieldId, value];
      }),
    );
    const fieldValues = buildFieldValuesFromFields(fields, answers);
    const { registrationId } = await insertRegistrationWithTicket(ctx, {
      event,
      name,
      email,
      fieldValues,
      sendConfirmationEmail: false,
    });
    await incrementFieldAnswerCountsFromValues(ctx, fieldValues);
    seeded.push({ registrationId, email });
    if (registration.checkedInAtMinute !== undefined && event.startDate !== undefined) {
      checkIns.push({
        registrationId,
        at: event.startDate + registration.checkedInAtMinute * MINUTE_MS,
      });
    }
  }
  await ctx.db.patch(event._id, { registeredCount: seeded.length, updatedAt: Date.now() });

  for (const { registrationId, at } of checkIns) {
    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
      .unique();
    const fresh = await ctx.db.get(event._id);
    if (!ticket || !fresh) throw new ConvexError("Seed ticket missing");
    await setTicketCheckedIn(ctx, ticket, fresh, true, organiser._id, at);
  }
  return seeded;
}

async function insertCampaign(
  ctx: MutationCtx,
  event: Doc<"events">,
  fields: Doc<"participantFields">[],
  registrations: SeededRegistration[],
  campaign: SeedCampaign,
  createdByUserId: Id<"users">,
) {
  const now = Date.now();
  const base = {
    eventId: event._id,
    channel: "email" as const,
    subject: campaign.subject,
    body: campaign.body,
    fields: fields.map(({ _id, key, label }) => ({ _id, key, label })),
    createdByUserId,
    updatedAt: now,
  };

  if (campaign.status === "scheduled") {
    const scheduledFor = utcMidnightInDays(0) + campaign.sendInHours * HOUR_MS;
    const campaignId = await ctx.db.insert("emailCampaigns", {
      ...base,
      status: "scheduled",
      scheduledFor,
      recipientCount: 0,
      batchesStarted: 0,
    });
    const dispatchFunctionId = await ctx.scheduler.runAt(
      scheduledFor,
      internal.communicationsDispatch.dispatch,
      { campaignId, cursor: null },
    );
    await ctx.db.patch(campaignId, { dispatchFunctionId });
    return;
  }

  const campaignId = await ctx.db.insert("emailCampaigns", {
    ...base,
    status: "sent",
    sentAt: now - campaign.daysBeforeSeed * DAY_MS,
    recipientCount: registrations.length,
    batchesStarted: 1,
  });
  for (const [index, { registrationId, email }] of registrations.entries()) {
    const outcome = campaign.outcomes[index] ?? { status: "delivered" };
    await ctx.db.insert("emailDeliveries", {
      campaignId,
      eventId: event._id,
      registrationId,
      toAddress: email,
      status: outcome.status,
      error: "error" in outcome ? outcome.error : undefined,
      updatedAt: now,
    });
  }
}

async function seedEvent(ctx: MutationCtx, ids: SeededIds, fixture: SeedEvent, images: ImageIds) {
  const startDate = utcMidnightInDays(fixture.startInDays);
  const durationDays = fixture.durationDays ?? 1;
  const eventId = await insertEvent(ctx, {
    orgId: ids.orgs[fixture.org],
    name: fixture.name,
    status: fixture.status,
    ticketPriceCents: fixture.ticketPriceCents,
    location: fixture.location,
    contactEmail: fixture.contactEmail,
    startDate,
    endDate: durationDays > 1 ? startDate + (durationDays - 1) * DAY_MS : undefined,
    description: richText(fixture.description),
  });
  await ctx.db.patch(eventId, {
    bannerStorageId: images[`event-${fixture.key}`],
    waitlistConfirmationText: fixture.waitlistConfirmationText,
  });
  const event = await ctx.db.get(eventId);
  if (!event) throw new ConvexError("Seed event missing");

  const fields = await insertFields(ctx, eventId, fixture);
  const organiser = ids.ownerMemberships[fixture.org];
  const registrations = await insertRegistrations(ctx, event, fields, fixture, organiser);

  for (const person of fixture.waitlist ?? []) {
    const { name, email } = validateAttendee(person.name, person.email);
    await ctx.db.insert("waitlistEntries", { eventId, name, email, updatedAt: Date.now() });
  }

  for (const code of fixture.discountCodes ?? []) {
    await ctx.db.insert("discountCodes", { eventId, ...code, updatedAt: Date.now() });
  }

  for (const campaign of fixture.campaigns ?? []) {
    await insertCampaign(ctx, event, fields, registrations, campaign, organiser.userId);
  }

  if (fixture.badgeTemplate) {
    await ctx.db.insert("printableTemplates", {
      eventId,
      sponsorLogos: [],
      ...normalizeBadgeConfig(badgeConfigSchema.parse(fixture.badgeTemplate)),
      updatedAt: Date.now(),
    });
  }
}

export const isSeeded = internalQuery({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    assertLocalDeployment();
    return (await findSeedOwner(ctx)) !== null;
  },
});

/** Writes the dataset, given the stored images. Does nothing if already seeded. */
export const writeDataset = internalMutation({
  args: { images: v.record(v.string(), v.id("_storage")) },
  handler: async (ctx, { images }): Promise<{ seeded: boolean }> => {
    assertLocalDeployment();
    if (await findSeedOwner(ctx)) {
      // Lost a race with another seed: drop the images this run stored.
      await Promise.all(Object.values(images).map((id) => ctx.storage.delete(id)));
      return { seeded: false };
    }
    const ids = await seedPeople(ctx);
    await linkStripeAccounts(ctx, ids.orgs);
    await applyBranding(ctx, ids.orgs, images);
    for (const event of seedEvents) {
      await seedEvent(ctx, ids, event, images);
    }
    return { seeded: true };
  },
});

/**
 * Writes the fixed dataset. Does nothing if the seed owner already exists.
 * Images are generated and stored here, since only actions can store files;
 * everything else is one transaction in `writeDataset`.
 */
export const seed = internalAction({
  args: {},
  handler: async (ctx): Promise<{ seeded: boolean }> => {
    assertLocalDeployment();
    if (await ctx.runQuery(internal.devSeed.isSeeded, {})) return { seeded: false };
    const images: ImageIds = {};
    for (const { key, image, size } of imageSpecs()) {
      const png = renderSeedImagePng(image, size[0], size[1]);
      images[key] = await ctx.storage.store(new Blob([png], { type: "image/png" }));
    }
    return await ctx.runMutation(internal.devSeed.writeDataset, { images });
  },
});

/** Deletes up to one batch from `table`. Returns true once the table is empty. */
export const clearTableBatch = internalMutation({
  args: { table: v.string() },
  handler: async (ctx, { table }): Promise<boolean> => {
    assertLocalDeployment();
    const tableName = APP_TABLES.find((name) => name === table);
    if (!tableName) throw new ConvexError(`Unknown table ${table}`);
    const docs = await ctx.db.query(tableName).take(CLEAR_BATCH);
    await Promise.all(docs.map((doc) => ctx.db.delete(doc._id)));
    return docs.length < CLEAR_BATCH;
  },
});

/** Deletes up to one batch of stored files. Returns true once storage is empty. */
export const clearStorageBatch = internalMutation({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    assertLocalDeployment();
    const files = await ctx.db.system.query("_storage").take(CLEAR_BATCH);
    await Promise.all(files.map((file) => ctx.storage.delete(file._id)));
    return files.length < CLEAR_BATCH;
  },
});

/**
 * Empties every app table and file storage, one batch per transaction.
 * Component data (the Resend queue) is left alone. The seeded scheduled
 * Campaign's dispatch stays scheduled and does nothing once its row is gone.
 */
export const reset = internalAction({
  args: {},
  handler: async (ctx): Promise<null> => {
    assertLocalDeployment();
    for (const table of APP_TABLES) {
      let empty = false;
      while (!empty) {
        empty = await ctx.runMutation(internal.devSeed.clearTableBatch, { table });
      }
    }
    let storageEmpty = false;
    while (!storageEmpty) {
      storageEmpty = await ctx.runMutation(internal.devSeed.clearStorageBatch, {});
    }
    return null;
  },
});

import { ConvexError, v } from "convex/values";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { z } from "zod";
import { components, internal } from "@/convex/_generated/api";
import type { Doc, Id, TableNames } from "@/convex/_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "@/convex/_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "@/convex/_generated/server";
import { countCompletedCheckout } from "@/convex/checkouts/revenue";
import { insertEvent } from "@/convex/events/edit";
import { badgeConfigSchema, normalizeBadgeConfig } from "@/shared/badge-config";
import type { BadgeConfig } from "@/shared/badge-config";
import { DELETE_BATCH_SIZE, deleteTableBatch } from "@/convex/lib/batch";
import { checkInTicket } from "@/convex/lib/checkIn";
import { addRegistrationCounts } from "@/convex/lib/registrationCounts";
import { normalizeHexColor } from "@/shared/color";
import { seedEvents } from "@/convex/dev/seedEvents";
import type { SeedCampaign, SeedEvent } from "@/convex/dev/seedEvents";
import { SEED_USER_KEYS, seedOrg, seedMemberships, seedUsers } from "@/convex/dev/seedFixtures";
import type { SeedImage } from "@/convex/dev/seedFixtures";
import { encodeSeedImagePng, renderSeedImagePixels } from "@/convex/dev/seedImages";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { assertLocalDeployment } from "@/convex/lib/localMode";
import { upsertAuthUser } from "@/convex/lib/authUsers";
import { incrementFieldAnswerCountsFromValues } from "@/convex/lib/participantFieldAnswerCounts";
import {
  buildFieldValuesFromFields,
  insertRegistrationWithTicket,
} from "@/convex/lib/registrations";
import { parseOrThrow } from "@/convex/lib/zodMutations";
import { personSchema } from "@/shared/person";
import { slugify } from "@/convex/lib/slug";
import { DEFAULT_TIME_ZONE, zonedWallClockToInstant } from "@/shared/time-zone";
import { FALLBACK_COUNTRY } from "@/shared/phone";
import { createCheckInSessionId } from "@/shared/check-in-sessions";
import type { DisputeStatus } from "@/shared/payment-disputes";
import type { NotificationEventType } from "@/shared/notification-events";
import schema from "@/convex/schema";
import { personIndexFields, personSearchText } from "@/convex/lib/tablePages";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MINUTE_MS = 60 * 1000;

const APP_TABLES = Object.keys(schema.tables).filter(
  (table): table is TableNames => table in schema.tables,
);

const SEED_MARKER = "dataset";

const STATE_LIMIT = 1000;

const IMAGE_SIZES = {
  logo: [800, 200],
  cover: [960, 540],
} as const;

type ImageIds = Record<string, Id<"_storage">>;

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

function imageSpecs(): { key: string; image: SeedImage; size: keyof typeof IMAGE_SIZES }[] {
  const orgImages = [{ key: "org-logo", image: seedOrg.logo, size: "logo" as const }];

  const eventImages = seedEvents.flatMap((event) =>
    event.cover ? [{ key: `event-${event.key}`, image: event.cover, size: "cover" as const }] : [],
  );

  return [...orgImages, ...eventImages];
}

async function hasSeedMarker(ctx: QueryCtx): Promise<boolean> {
  return (
    (await ctx.db
      .query("devSeedState")
      .withIndex("by_key", (q) => q.eq("key", SEED_MARKER))
      .unique()) !== null
  );
}

type SeededIds = {
  org: Id<"organizations">;
  adminMembership: Doc<"memberships">;
};

async function seedPeople(ctx: MutationCtx): Promise<SeededIds> {
  const users = new Map<(typeof SEED_USER_KEYS)[number], Id<"users">>();

  for (const key of SEED_USER_KEYS) {
    const user = seedUsers[key];
    const name = [user.firstName, user.lastName].filter(Boolean).join(" ");

    const subject = Result.getOrElse(await upsertAuthUser(ctx, user.email, name), () =>
      shouldNeverHappen(`Seed user ${key} is an unverified single sign-on user`),
    );

    const existing = await ctx.db
      .query("users")
      .withIndex("by_subject", (q) => q.eq("subject", subject))
      .unique();

    if (existing) {
      await ctx.db.patch("users", existing._id, {
        email: user.email,
        name: existing.nameCustomized ? existing.name : name,
        updatedAt: Date.now(),
      });
      users.set(key, existing._id);
      continue;
    }

    users.set(
      key,
      await ctx.db.insert("users", {
        subject,
        email: user.email,
        name,
        nameCustomized: false,
        avatarCustomized: false,
        updatedAt: Date.now(),
      }),
    );
  }

  const existingOrg = await ctx.db.query("organizations").first();

  const org: Id<"organizations"> =
    existingOrg?._id ??
    (await ctx.db.insert("organizations", {
      name: seedOrg.name,
      timeZone: DEFAULT_TIME_ZONE,
      country: FALLBACK_COUNTRY,
      links: [],
      updatedAt: Date.now(),
    }));

  let adminMembership: Doc<"memberships"> | null = null;

  for (const membership of seedMemberships) {
    const userId = users.get(membership.user);

    if (!userId) shouldNeverHappen(`Seed user ${membership.user} missing`);

    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_org_and_user", (q) => q.eq("orgId", org).eq("userId", userId))
      .unique();

    const membershipId = existing
      ? (await ctx.db.patch("memberships", existing._id, {
          status: "active",
          role: membership.role,
          updatedAt: Date.now(),
        }),
        existing._id)
      : await ctx.db.insert("memberships", {
          orgId: org,
          userId,
          role: membership.role,
          status: "active",
          updatedAt: Date.now(),
        });

    const row = await ctx.db.get("memberships", membershipId);

    if (!row) shouldNeverHappen("Seed admin membership missing");
    adminMembership = row;
  }

  if (!adminMembership) shouldNeverHappen("Seed needs an admin membership");

  return { org, adminMembership };
}

async function applyBranding(ctx: MutationCtx, org: Id<"organizations">, images: ImageIds) {
  await ctx.db.patch("organizations", org, {
    name: seedOrg.name,
    accentColor: Result.getOrElse(normalizeHexColor(seedOrg.accentColor), () =>
      shouldNeverHappen("Seed organisation accent colour is not #rrggbb"),
    ),
    publicDescription: richText([seedOrg.publicDescription]),
    links: seedOrg.links,
    logoStorageId: images["org-logo"],
    updatedAt: Date.now(),
  });
}

async function insertFields(ctx: MutationCtx, eventId: Id<"events">, fixture: SeedEvent) {
  const fields: Doc<"participantFields">[] = [];

  for (const [order, field] of (fixture.fields ?? []).entries()) {
    if (slugify(field.label) !== field.key) {
      shouldNeverHappen(`Seed field key ${field.key} should be ${slugify(field.label)}`);
    }

    const fieldId = await ctx.db.insert("participantFields", {
      eventId,
      ...field,
      order,
      answerCount: 0,
      optionAnswerCounts: {},
      optionsRevision: 0,
      updatedAt: Date.now(),
    });

    const doc = await ctx.db.get("participantFields", fieldId);

    if (doc) fields.push(doc);
  }

  return fields;
}

type SeededRegistration = { registrationId: Id<"registrations">; email: string };

type SeededDispute = {
  checkoutId: Id<"checkoutSessions">;
  status: DisputeStatus;
  amountCents: number;
};

function discountedPrice(priceCents: number, code: Doc<"discountCodes"> | undefined): number {
  if (!code) return priceCents;

  if (code.type === "free") return 0;

  if (code.type === "percent") return Math.round(priceCents * (1 - code.value / 100));

  return Math.max(0, priceCents - code.value);
}

async function insertPaidCheckout(
  ctx: MutationCtx,
  event: Doc<"events">,
  registrationId: Id<"registrations">,
  person: { name: string; email: string; fieldValues: Doc<"registrations">["fieldValues"] },
  code: Doc<"discountCodes"> | undefined,
): Promise<{ checkoutId: Id<"checkoutSessions">; amountCents: number }> {
  const now = Date.now();
  const amountCents = discountedPrice(event.ticketPriceCents, code);

  const checkoutId = await ctx.db.insert("checkoutSessions", {
    eventId: event._id,
    attendeeName: person.name,
    attendeeEmail: person.email,
    searchText: personSearchText(person.name, person.email),
    fieldValues: person.fieldValues,
    discount: code
      ? { codeId: code._id, code: code.code, amountCents: event.ticketPriceCents - amountCents }
      : undefined,
    amountCents,
    status: "completed",
    detail: { kind: "completed", registrationId, completedAt: now, ticketHandoffOpen: false },
    submissionKey: `seed-${registrationId}`,
    stripeExpiresAt: Math.floor(now / 1000),
    expiresAt: now,
    updatedAt: now,
  });

  await countCompletedCheckout(ctx, { eventId: event._id, amountCents });

  return { checkoutId, amountCents };
}

async function insertRegistrations(
  ctx: MutationCtx,
  event: Doc<"events">,
  fields: Doc<"participantFields">[],
  fixture: SeedEvent,
  organiser: Doc<"memberships">,
  codes: Map<string, Doc<"discountCodes">>,
): Promise<{ registrations: SeededRegistration[]; disputes: SeededDispute[] }> {
  const fieldIdByKey = new Map(fields.map((field) => [field.key, field._id]));
  const seeded: SeededRegistration[] = [];
  const disputes: SeededDispute[] = [];
  const checkIns: { registrationId: Id<"registrations">; sessionId: string; at: number }[] = [];
  const org = await ctx.db.get("organizations", event.orgId);
  const timeZone = org?.timeZone ?? DEFAULT_TIME_ZONE;
  const country = org?.country ?? FALLBACK_COUNTRY;

  for (const registration of fixture.registrations ?? []) {
    const { name, email } = parseOrThrow(personSchema, registration);

    const answers = Object.fromEntries(
      Object.entries(registration.answers ?? {}).map(([key, value]) => {
        const fieldId = fieldIdByKey.get(key);

        if (!fieldId) shouldNeverHappen(`Seed answer for unknown field ${key}`);

        return [fieldId, value];
      }),
    );

    const built = buildFieldValuesFromFields(fields, answers, {}, country);

    if (Result.isFailure(built)) shouldNeverHappen("Seed answers must be valid");

    const fieldValues = built.success;

    const { registrationId } = await insertRegistrationWithTicket(ctx, {
      event,
      name,
      email,
      fieldValues,
      confirmationEmailDelayMs: null,
    });

    await incrementFieldAnswerCountsFromValues(ctx, fieldValues);
    seeded.push({ registrationId, email });

    if (event.ticketPriceCents > 0) {
      const code = registration.discountCode ? codes.get(registration.discountCode) : undefined;

      if (registration.discountCode && !code) {
        shouldNeverHappen(`Seed discount code ${registration.discountCode} missing`);
      }

      const checkout = await insertPaidCheckout(
        ctx,
        event,
        registrationId,
        { name, email, fieldValues },
        code,
      );

      if (registration.dispute) disputes.push({ ...checkout, status: registration.dispute });
    }

    for (const { session, minute } of registration.checkIns ?? []) {
      const sessionId = event.checkInSessions[session]?.id;

      if (!sessionId || event.startDate === undefined) {
        shouldNeverHappen(`Seed check-in session ${session} missing`);
      }

      checkIns.push({
        registrationId,
        sessionId,
        at: zonedWallClockToInstant(
          event.startDate + session * DAY_MS + minute * MINUTE_MS,
          timeZone,
        ),
      });
    }
  }

  await addRegistrationCounts(ctx, event._id, { registeredCount: seeded.length });

  for (const { registrationId, sessionId, at } of checkIns) {
    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_registration", (q) => q.eq("registrationId", registrationId))
      .unique();

    const fresh = await ctx.db.get("events", event._id);

    if (!ticket) shouldNeverHappen("Seed ticket missing");

    if (!fresh) shouldNeverHappen("Seed event missing after updating registration count");

    const checkedIn = await checkInTicket(ctx, ticket, fresh, organiser._id, {
      notify: false,
      now: at,
      sessionId,
    });

    if (Result.isFailure(checkedIn)) shouldNeverHappen("Seed check-in refused");
  }

  return { registrations: seeded, disputes };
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

  const body = richText(campaign.body);

  const base = {
    eventId: event._id,
    subject: campaign.subject,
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
      dispatchedCount: 0,
      batchesStarted: 0,
    });

    await ctx.db.insert("emailCampaignBodies", { campaignId, eventId: event._id, body });

    const dispatchFunctionId = await ctx.scheduler.runAt(
      scheduledFor,
      internal.communications.campaignDispatch.dispatch,
      { campaignId, cursor: null },
    );

    await ctx.db.patch("emailCampaigns", campaignId, { dispatchFunctionId });

    return;
  }

  const campaignId = await ctx.db.insert("emailCampaigns", {
    ...base,
    status: "sent",
    sentAt: now - campaign.daysBeforeSeed * DAY_MS,
    recipientCount: registrations.length,
    dispatchedCount: registrations.length,
    batchesStarted: 1,
  });

  await ctx.db.insert("emailCampaignBodies", { campaignId, eventId: event._id, body });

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

function seedBadgeConfig(key: SeedEvent["key"], template: BadgeConfig) {
  const parsed = badgeConfigSchema.safeParse(template);

  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);

    return shouldNeverHappen(`Seed event ${key} badge template is invalid (${issues.join("; ")})`);
  }

  const normalized = normalizeBadgeConfig(parsed.data);

  if (Result.isFailure(normalized)) {
    return shouldNeverHappen(
      `Seed event ${key} badge template has an invalid colour at ${normalized.failure.path.join(".")}`,
    );
  }

  return normalized.success;
}

async function seedEvent(
  ctx: MutationCtx,
  ids: SeededIds,
  fixture: SeedEvent,
  images: ImageIds,
): Promise<SeededDispute[]> {
  const startDate = utcMidnightInDays(fixture.startInDays);
  const durationDays = fixture.durationDays ?? 1;

  const eventId = await insertEvent(ctx, {
    orgId: ids.org,
    name: fixture.name,
    status: fixture.status,
    ticketPriceCents: fixture.ticketPriceCents,
    capacity: fixture.capacity,
    allowMultipleRegistrationsPerEmail: fixture.allowMultipleRegistrationsPerEmail,
    location: fixture.location,
    contactEmail: fixture.contactEmail,
    startDate,
    endDate: durationDays > 1 ? startDate + (durationDays - 1) * DAY_MS : undefined,
    startTime: fixture.startTime,
    endTime: fixture.endTime,
    description: richText(fixture.description),
  });

  const sessions = fixture.checkInSessions?.map((name) => ({
    id: createCheckInSessionId(),
    name,
  }));

  await ctx.db.patch("events", eventId, {
    bannerStorageId: images[`event-${fixture.key}`],
    waitlistConfirmationText: fixture.waitlistConfirmationText,
    ...(sessions && {
      checkInSessions: sessions,
      activeCheckInSessionId: (
        sessions[0] ?? shouldNeverHappen(`Seed event ${fixture.key} has an empty session list`)
      ).id,
    }),
  });
  const event = await ctx.db.get("events", eventId);

  if (!event) shouldNeverHappen("Seed event missing");

  const codes = new Map<string, Doc<"discountCodes">>();

  for (const code of fixture.discountCodes ?? []) {
    const codeId = await ctx.db.insert("discountCodes", {
      eventId,
      ...code,
      updatedAt: Date.now(),
    });

    const doc = await ctx.db.get("discountCodes", codeId);

    if (doc) codes.set(doc.code, doc);
  }

  const fields = await insertFields(ctx, eventId, fixture);
  const organiser = ids.adminMembership;

  const { registrations, disputes } = await insertRegistrations(
    ctx,
    event,
    fields,
    fixture,
    organiser,
    codes,
  );

  for (const person of fixture.waitlist ?? []) {
    const { name, email } = parseOrThrow(personSchema, person);
    await ctx.db.insert("waitlistEntries", {
      eventId,
      name,
      email,
      ...personIndexFields(name, email),
      updatedAt: Date.now(),
    });
  }

  await addRegistrationCounts(ctx, eventId, { waitlistCount: fixture.waitlist?.length ?? 0 });

  for (const campaign of fixture.campaigns ?? []) {
    await insertCampaign(ctx, event, fields, registrations, campaign, organiser.userId);
  }

  if (fixture.badgeTemplate) {
    await ctx.db.insert("badgeTemplates", {
      eventId,
      sponsorLogos: [],
      ...seedBadgeConfig(fixture.key, fixture.badgeTemplate),
      updatedAt: Date.now(),
    });
  }

  return disputes;
}

const seedNotifications: {
  label: string;
  address: string;
  enabledEvents: NotificationEventType[];
  verified: boolean;
}[] = [
  {
    label: "Events inbox",
    address: "events@wrenfield.example.org",
    enabledEvents: ["registration.created", "waitlist.joined", "event.full", "campaign.failed"],
    verified: true,
  },
  {
    label: "Treasurer",
    address: "treasurer@wrenfield.example.org",
    enabledEvents: ["payment.received", "payment.disputed", "payment.refund_failed"],
    verified: true,
  },
  {
    label: "Door helpers",
    address: "door@wrenfield.example.org",
    enabledEvents: ["registration.checked_in"],
    verified: false,
  },
];

async function insertNotifications(ctx: MutationCtx, orgId: Id<"organizations">) {
  for (const { label, address, enabledEvents, verified } of seedNotifications) {
    await ctx.db.insert("notifications", {
      orgId,
      label,
      enabledEvents,
      connection: { channel: "email", address },
      verification: verified ? { kind: "verified", verifiedAt: Date.now() } : { kind: "none" },
      updatedAt: Date.now(),
    });
  }
}

const DEV_SEED_ONLY_MESSAGE = "Dev seed functions only run on a local Convex backend";

/** Returns whether the local dev seed dataset marker is present; local deployments only. */
export const isSeeded = internalQuery({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    assertLocalDeployment(DEV_SEED_ONLY_MESSAGE);

    return await hasSeedMarker(ctx);
  },
});

/** Returns local seed status and up to 1000 user account summaries; local deployments only. */
export const authAccounts = internalQuery({
  args: {},
  handler: async (ctx) => {
    assertLocalDeployment("Local state is only available on a local Convex backend");
    const users = await ctx.db.query("users").take(STATE_LIMIT);

    return {
      seeded: await hasSeedMarker(ctx),
      users: users.map(({ subject, email, name, profilePictureUrl }) => ({
        subject,
        email,
        name,
        pictureUrl: profilePictureUrl,
      })),
    };
  },
});

/** Writes the dev seed dataset on a local deployment if unseeded, otherwise deletes the uploaded images and returns `{ seeded: false, disputes: [] }`. */
export const writeDataset = internalMutation({
  args: { images: v.record(v.string(), v.id("_storage")) },
  handler: async (ctx, { images }): Promise<{ seeded: boolean; disputes: SeededDispute[] }> => {
    assertLocalDeployment(DEV_SEED_ONLY_MESSAGE);

    if (await hasSeedMarker(ctx)) {
      await Promise.all(Object.values(images).map((id) => ctx.storage.delete(id)));

      return { seeded: false, disputes: [] };
    }

    const ids = await seedPeople(ctx);
    await applyBranding(ctx, ids.org, images);
    await insertNotifications(ctx, ids.org);
    const disputes: SeededDispute[] = [];

    for (const event of seedEvents) {
      disputes.push(...(await seedEvent(ctx, ids, event, images)));
    }

    await ctx.db.insert("devSeedState", { key: SEED_MARKER, seededAt: Date.now() });

    return { seeded: true, disputes };
  },
});

const seedDataset = Effect.fn("seedDataset")(function* (
  ctx: ActionCtx,
): Effect.fn.Return<{ seeded: boolean }> {
  if (yield* Effect.promise(() => ctx.runQuery(internal.dev.seed.isSeeded, {}))) {
    return { seeded: false };
  }

  const images: ImageIds = {};

  const pixels = {
    logo: renderSeedImagePixels(...IMAGE_SIZES.logo),
    cover: renderSeedImagePixels(...IMAGE_SIZES.cover),
  };

  for (const { key, image, size } of imageSpecs()) {
    const png = encodeSeedImagePng(image, pixels[size]);

    images[key] = yield* Effect.promise(() =>
      ctx.storage.store(new Blob([png], { type: "image/png" })),
    );
  }

  const { seeded, disputes } = yield* Effect.promise(() =>
    ctx.runMutation(internal.dev.seed.writeDataset, { images }),
  );

  for (const [index, dispute] of disputes.entries()) {
    yield* Effect.promise(() =>
      ctx.runMutation(internal.checkouts.disputes.recordDispute, {
        ...dispute,
        stripeDisputeId: `dp_seed_${index + 1}`,
      }),
    );
  }

  return { seeded };
});

/** Generates seed images, writes the dev dataset, and records seed Payment disputes on a local deployment if not already seeded. */
export const seed = internalAction({
  args: {},
  handler: async (ctx): Promise<{ seeded: boolean }> => {
    assertLocalDeployment(DEV_SEED_ONLY_MESSAGE);

    return await runConvexAction(seedDataset(ctx), casesHandled);
  },
});

/** Deletes one batch from the named application table on a local deployment and returns whether the table is now empty. */
export const clearTableBatch = internalMutation({
  args: { table: v.string() },
  handler: async (ctx, { table }): Promise<boolean> => {
    assertLocalDeployment(DEV_SEED_ONLY_MESSAGE);
    const tableName = APP_TABLES.find((name) => name === table);

    if (!tableName)
      throw new ConvexError(`Unknown table ${table}. Pass one of the tables in APP_TABLES.`);

    return await deleteTableBatch(ctx, tableName);
  },
});

const AUTH_MODELS = ["session", "account", "verification", "user", "rateLimit"] as const;

/** Deletes one batch from a Better Auth adapter model on a local deployment and returns whether no rows remain. */
export const clearAuthBatch = internalMutation({
  args: { model: v.union(...AUTH_MODELS.map((model) => v.literal(model))) },
  handler: async (ctx, { model }): Promise<boolean> => {
    assertLocalDeployment(DEV_SEED_ONLY_MESSAGE);

    const result: unknown = await ctx.runMutation(components.betterAuth.adapter.deleteMany, {
      input: { model },
      paginationOpts: { cursor: null, numItems: DELETE_BATCH_SIZE },
    });

    return z.object({ isDone: z.boolean() }).parse(result).isDone;
  },
});

/** Deletes one batch of Convex storage files on a local deployment and returns whether storage is now empty. */
export const clearStorageBatch = internalMutation({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    assertLocalDeployment(DEV_SEED_ONLY_MESSAGE);
    const files = await ctx.db.system.query("_storage").take(DELETE_BATCH_SIZE);
    await Promise.all(files.map((file) => ctx.storage.delete(file._id)));

    return files.length < DELETE_BATCH_SIZE;
  },
});

/** Runs `deleteBatch` until it answers that nothing is left. */
const clearInBatches = Effect.fnUntraced(function* (deleteBatch: () => Promise<boolean>) {
  let empty = false;

  while (!empty) empty = yield* Effect.promise(deleteBatch);
});

const clearDeployment = Effect.fn("clearDeployment")(function* (
  ctx: ActionCtx,
): Effect.fn.Return<null> {
  for (const table of APP_TABLES) {
    yield* clearInBatches(() => ctx.runMutation(internal.dev.seed.clearTableBatch, { table }));
  }

  for (const model of AUTH_MODELS) {
    yield* clearInBatches(() => ctx.runMutation(internal.dev.seed.clearAuthBatch, { model }));
  }

  yield* clearInBatches(() => ctx.runMutation(internal.dev.seed.clearStorageBatch, {}));

  return null;
});

/** Clears all application tables, the Better Auth user, session, account, verification, and rate limit records, and storage files on a local deployment. */
export const reset = internalAction({
  args: {},
  handler: async (ctx): Promise<null> => {
    assertLocalDeployment(DEV_SEED_ONLY_MESSAGE);

    return await runConvexAction(clearDeployment(ctx), casesHandled);
  },
});

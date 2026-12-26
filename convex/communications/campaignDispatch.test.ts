/// <reference types="vite/client" />
import type { EmailEvent } from "@convex-dev/resend";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { emailId } from "@/convex/test/resend.testHelper";
import type { TestConvex } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { RichTextContent } from "@/shared/rich-text";
import schema from "@/convex/schema";
import { nextOutboxStatus } from "@/convex/dev/outbox";
import { captureLogLines, loggedLines } from "@/convex/lib/log.testHelper";
import {
  insertEvent,
  insertOrganization,
  insertAdmin,
  insertRegistration,
  richTextDoc,
  eventWithCounts,
} from "@/convex/test/huiaFixtures.testHelper";
import { buildVariableMap } from "@/shared/template-variables";
import { itemAt } from "@/shared/item-at-test-helper";
import { Resend } from "@convex-dev/resend";
import { register as registerResend } from "@convex-dev/resend/test";
import {
  enqueueDeliveries,
  finishCampaignBatch,
  handleEmailEvent,
} from "@/convex/communications/campaignDispatch";
import {
  conflictingWrites,
  recordDatabaseAccess,
  runMutationHandler,
} from "@/convex/test/occ.testHelper";
import type { DatabaseAccess } from "@/convex/test/occ.testHelper";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

const STALLED_BATCH_MS = 30 * 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function setUpCampaign(recipientCount: number, options?: Parameters<typeof convexTest>[2]) {
  const t = convexTest(schema, modules, options);

  const { event, campaignId, user } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const seededEvent = await insertEvent(ctx, { orgId: organization._id });
    const { user: seededAdmin } = await insertAdmin(ctx, organization._id);

    for (let index = 0; index < recipientCount; index += 1) {
      await insertRegistration(ctx, {
        event: seededEvent,
        email: `participant${index}@example.com`,
      });
    }

    const seededCampaignId = await ctx.db.insert("emailCampaigns", {
      eventId: seededEvent._id,
      subject: "Event update",
      fields: [],
      status: "scheduled",
      createdByUserId: seededAdmin._id,
      recipientCount: 0,
      batchesStarted: 0,
      updatedAt: Date.now(),
    });

    await ctx.db.insert("emailCampaignBodies", {
      campaignId: seededCampaignId,
      eventId: seededEvent._id,
      body: richTextDoc("Hello {{ name }}"),
    });

    return { event: seededEvent, campaignId: seededCampaignId, user: seededAdmin };
  });

  return { t, event, campaignId, user };
}

function deliveriesFor(t: TestConvex<typeof schema>, campaignId: Doc<"emailCampaigns">["_id"]) {
  return t.run(
    async (ctx) =>
      await ctx.db
        .query("emailDeliveries")
        .withIndex("by_campaign", (q) => q.eq("campaignId", campaignId))
        .collect(),
  );
}

/** Cancels the queued `sendBatch`, as if the action had died, so only recovery can finish the batch. */
async function killScheduledSend(t: TestConvex<typeof schema>) {
  await t.run(async (ctx) => {
    for await (const job of ctx.db.system.query("_scheduled_functions")) {
      if (job.state.kind === "pending") await ctx.scheduler.cancel(job._id);
    }
  });
}

/** Backdates the Campaign's last update past the stall window. */
async function stallCampaign(t: TestConvex<typeof schema>, campaignId: Id<"emailCampaigns">) {
  await t.run(
    async (ctx) =>
      await ctx.db.patch("emailCampaigns", campaignId, {
        updatedAt: Date.now() - STALLED_BATCH_MS - 60_000,
      }),
  );
}

function resendEvent(type: "email.sent" | "email.delivered"): EmailEvent {
  const timestamp = new Date().toISOString();

  return {
    type,
    created_at: timestamp,
    data: {
      email_id: "email_1",
      created_at: timestamp,
      from: "tickets@events.local",
      to: "participant0@example.com",
      subject: "Event update",
    },
  };
}

test("each registration gets its own pending delivery", async () => {
  const { t, event, campaignId } = await setUpCampaign(3);

  await t.mutation(internal.communications.campaignDispatch.dispatch, {
    campaignId,
    cursor: null,
  });

  const deliveries = await deliveriesFor(t, campaignId);
  expect(deliveries).toHaveLength(3);
  expect(
    deliveries.map((delivery) => delivery.toAddress).toSorted((a, b) => a.localeCompare(b)),
  ).toEqual(["participant0@example.com", "participant1@example.com", "participant2@example.com"]);
  expect(deliveries.every((delivery) => delivery.status === "pending")).toBe(true);

  const state = await t.run(async (ctx) => ({
    campaign: await ctx.db.get("emailCampaigns", campaignId),
    event: await eventWithCounts(ctx, event._id),
  }));

  expect(state.campaign?.status).toBe("sending");
  expect(state.campaign?.recipientCount).toBe(3);
  expect(state.event?.registeredCount).toBe(3);
});

test("delivery statuses only move forward", async () => {
  const { t, campaignId } = await setUpCampaign(1);

  await t.mutation(internal.communications.campaignDispatch.dispatch, {
    campaignId,
    cursor: null,
  });
  const [delivery] = await deliveriesFor(t, campaignId);

  if (!delivery) throw new Error("Expected a delivery");

  await t.run(
    async (ctx) =>
      await ctx.db.patch("emailDeliveries", delivery._id, {
        status: "queued",
        resendEmailId: emailId("email_1"),
        updatedAt: Date.now(),
      }),
  );

  await t.mutation(internal.communications.campaignDispatch.handleEmailEvent, {
    id: emailId("email_1"),
    event: resendEvent("email.delivered"),
  });
  const delivered = await t.run(async (ctx) => await ctx.db.get("emailDeliveries", delivery._id));
  expect(delivered?.status).toBe("delivered");

  await t.mutation(internal.communications.campaignDispatch.handleEmailEvent, {
    id: emailId("email_1"),
    event: resendEvent("email.sent"),
  });

  const afterLateSent = await t.run(
    async (ctx) => await ctx.db.get("emailDeliveries", delivery._id),
  );

  expect(afterLateSent?.status).toBe("delivered");
});

test("stalled-batch recovery reaches a stalled batch behind 100 stalled campaigns without one", async () => {
  useDevOutbox();
  const { t, event, user, campaignId } = await setUpCampaign(1);

  await t.mutation(internal.communications.campaignDispatch.dispatch, { campaignId, cursor: null });
  await killScheduledSend(t);

  const stalledAt = Date.now() - STALLED_BATCH_MS - 60_000;

  await t.run(async (ctx) => {
    for (let index = 0; index < 100; index += 1) {
      await ctx.db.insert("emailCampaigns", {
        eventId: event._id,
        subject: "Never dispatched",
        fields: [],
        status: "sending",
        createdByUserId: user._id,
        recipientCount: 0,
        batchesStarted: 0,
        updatedAt: stalledAt - 1000 - index,
      });
    }

    await ctx.db.patch("emailCampaigns", campaignId, { updatedAt: stalledAt });
  });
  captureLogLines();

  await t.mutation(internal.communications.campaignDispatch.recoverStalledCampaigns, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect((await readCampaign(t, campaignId))?.activeBatch).toBeUndefined();
  expect(await outboxRecipients(t)).toEqual(["participant0@example.com"]);
});

test("stalled-batch recovery settles more full batches than one transaction can hold", async () => {
  const { t, event, user } = await setUpCampaign(1, { transactionLimits: true });
  const stalledAt = Date.now() - STALLED_BATCH_MS - 60_000;

  /** Settling a full batch reads 200 documents, so 25 of them exceed Convex's 4,096 reads per transaction. */
  const campaignIds = await t.run(async (ctx) => {
    const registration = await ctx.db.query("registrations").first();

    if (!registration) throw new Error("Expected a registration");

    const inserted: Id<"emailCampaigns">[] = [];

    for (let index = 0; index < 25; index += 1) {
      const campaignId = await ctx.db.insert("emailCampaigns", {
        eventId: event._id,
        subject: "Stalled",
        fields: [],
        status: "sending",
        dispatchStartedAt: stalledAt,
        createdByUserId: user._id,
        recipientCount: 100,
        batchesStarted: 1,
        updatedAt: stalledAt,
      });

      const deliveryIds: Id<"emailDeliveries">[] = [];

      for (let delivery = 0; delivery < 100; delivery += 1) {
        deliveryIds.push(
          await ctx.db.insert("emailDeliveries", {
            campaignId,
            eventId: event._id,
            registrationId: registration._id,
            toAddress: registration.attendeeEmail,
            status: "pending",
            updatedAt: stalledAt,
          }),
        );
      }

      await ctx.db.patch("emailCampaigns", campaignId, {
        activeBatch: { number: 1, deliveryIds, nextCursor: null, resumed: true },
      });
      inserted.push(campaignId);
    }

    return inserted;
  });

  captureLogLines();

  await t.mutation(internal.communications.campaignDispatch.recoverStalledCampaigns, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  for (const campaignId of campaignIds) {
    expect((await readCampaign(t, campaignId))?.status).toBe("sent");
  }
});

test("a batch that stalls again after being resumed fails its pending deliveries and advances the campaign", async () => {
  const { t, campaignId } = await setUpCampaign(2);

  await t.mutation(internal.communications.campaignDispatch.dispatch, {
    campaignId,
    cursor: null,
  });
  await killScheduledSend(t);
  await stallCampaign(t, campaignId);
  await t.mutation(internal.communications.campaignDispatch.recoverCampaignBatch, {
    campaignId,
    batchNumber: 1,
  });
  await killScheduledSend(t);
  await stallCampaign(t, campaignId);

  const logs = captureLogLines();

  await t.mutation(internal.communications.campaignDispatch.recoverStalledCampaigns, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(logs()).toEqual([
    {
      level: "error",
      message: expect.stringContaining("were not sent before their batch ended"),
      campaignId,
      emailsNotSent: 2,
    },
    { level: "info", message: "Scheduled recovery of stalled campaigns", campaignsScheduled: 1 },
  ]);

  const deliveries = await deliveriesFor(t, campaignId);
  expect(deliveries).toHaveLength(2);
  expect(
    deliveries.every(
      (delivery) => delivery.status === "failed" && delivery.error === "Send did not complete",
    ),
  ).toBe(true);

  const campaign = await t.run(async (ctx) => await ctx.db.get("emailCampaigns", campaignId));
  expect(campaign?.status).toBe("sent");
  expect(campaign?.activeBatch).toBeUndefined();
});

test("webhooks for a batch's handed-off emails do not conflict with finishing the batch", async () => {
  const { t, campaignId } = await setUpCampaign(100);

  await t.mutation(internal.communications.campaignDispatch.dispatch, { campaignId, cursor: null });

  const deliveries = await deliveriesFor(t, campaignId);
  const handedOff = deliveries.slice(0, 98);
  const stillPending = deliveries.slice(98);

  await t.run(async (ctx) => {
    for (const [index, delivery] of handedOff.entries()) {
      await ctx.db.patch("emailDeliveries", delivery._id, {
        status: "queued",
        resendEmailId: emailId(`email_${index}`),
        updatedAt: Date.now(),
      });
    }
  });

  const finishing = await t.run(async (ctx) => {
    const recorded = recordDatabaseAccess(ctx);
    await runMutationHandler(finishCampaignBatch, recorded.ctx, { campaignId, batchNumber: 1 });

    return recorded.access;
  });

  const webhooks: DatabaseAccess = { reads: [], writes: [] };

  for (const [index] of handedOff.entries()) {
    const webhook = await t.run(async (ctx) => {
      const recorded = recordDatabaseAccess(ctx);
      await runMutationHandler(handleEmailEvent, recorded.ctx, {
        id: emailId(`email_${index}`),
        event: resendEvent(index % 2 === 0 ? "email.sent" : "email.delivered"),
      });

      return recorded.access;
    });

    webhooks.writes.push(...webhook.writes);
  }

  expect(webhooks.writes).toHaveLength(98);
  expect(conflictingWrites(finishing, webhooks)).toEqual([]);

  const settled = await deliveriesFor(t, campaignId);
  const deliveryById = new Map(settled.map((delivery) => [delivery._id, delivery]));

  expect(stillPending.map((delivery) => deliveryById.get(delivery._id))).toMatchObject([
    { status: "failed", error: "Send did not complete" },
    { status: "failed", error: "Send did not complete" },
  ]);
  expect(handedOff.every((delivery) => deliveryById.get(delivery._id)?.status !== "failed")).toBe(
    true,
  );
  expect((await readCampaign(t, campaignId))?.activeBatch).toBeUndefined();
});

test("dispatch starts a campaign only once", async () => {
  const { t, campaignId } = await setUpCampaign(1);

  await t.mutation(internal.communications.campaignDispatch.dispatch, {
    campaignId,
    cursor: null,
  });
  await t.mutation(internal.communications.campaignDispatch.dispatch, {
    campaignId,
    cursor: null,
  });

  const deliveries = await deliveriesFor(t, campaignId);
  expect(deliveries).toHaveLength(1);

  const campaign = await t.run(async (ctx) => await ctx.db.get("emailCampaigns", campaignId));
  expect(campaign?.status).toBe("sending");
  expect(campaign?.recipientCount).toBe(1);
  expect(campaign?.batchesStarted).toBe(1);
});

test("send-now and cancel reject a campaign that is already sending", async () => {
  const { t, campaignId, user } = await setUpCampaign(1);

  await t.mutation(internal.communications.campaignDispatch.dispatch, {
    campaignId,
    cursor: null,
  });

  await expect(
    t
      .withIdentity({ subject: user.subject })
      .mutation(api.communications.campaigns.sendScheduledNow, { campaignId }),
  ).rejects.toThrow("Only a scheduled campaign can be sent now");
  await expect(
    t
      .withIdentity({ subject: user.subject })
      .mutation(api.communications.campaigns.cancelScheduled, { campaignId }),
  ).rejects.toThrow("Only a scheduled campaign can be cancelled");

  const auditsAfterRefusedSend = await t.run(async (ctx) => await ctx.db.query("auditLog").take(1));

  expect(auditsAfterRefusedSend).toEqual([]);
});

test("send-now moves a scheduled campaign to sending", async () => {
  const { t, event, campaignId, user } = await setUpCampaign(1);

  await t
    .withIdentity({ subject: user.subject })
    .mutation(api.communications.campaigns.sendScheduledNow, { campaignId });

  const campaign = await t.run(async (ctx) => await ctx.db.get("emailCampaigns", campaignId));
  expect(campaign?.status).toBe("sending");
  expect(campaign?.scheduledFor).toBeUndefined();

  const audits = await t.run(async (ctx) => await ctx.db.query("auditLog").take(2));

  expect(audits).toEqual([
    expect.objectContaining({
      action: "Requested campaign send",
      actorId: user._id,
      eventId: event._id,
      targets: [expect.objectContaining({ id: campaignId })],
    }),
  ]);
});

test("cancel marks a scheduled campaign canceled", async () => {
  const { t, campaignId, user } = await setUpCampaign(1);

  await t
    .withIdentity({ subject: user.subject })
    .mutation(api.communications.campaigns.cancelScheduled, { campaignId });

  const campaign = await t.run(async (ctx) => await ctx.db.get("emailCampaigns", campaignId));
  expect(campaign?.status).toBe("canceled");
});

test("outbox status only moves forward", () => {
  const rank = { queued: 0, sent: 1, delivered: 2 };
  const events = ["sent", "delivered"] as const;

  for (const current of ["queued", "sent", "delivered"] as const) {
    for (const event of events) {
      expect(nextOutboxStatus(current, event)).toBe(rank[event] > rank[current] ? event : null);
    }
  }
});

test("listForEvent returns projected summary fields while getCampaign loads the stored body", async () => {
  const { t, event, campaignId, user } = await setUpCampaign(0);

  const list = await t
    .withIdentity({ subject: user.subject })
    .query(api.communications.campaigns.listForEvent, { eventId: event._id });

  expect(list.items).toHaveLength(1);
  expect(Object.keys(list.items[0] ?? {}).toSorted()).toEqual([
    "_creationTime",
    "_id",
    "recipientCount",
    "status",
    "subject",
  ]);

  const detail = await t
    .withIdentity({ subject: user.subject })
    .query(api.communications.campaigns.getCampaign, { eventId: event._id, campaignId });

  expect(detail?.campaign.body).toEqual(richTextDoc("Hello {{ name }}"));
});

test("prepareTestSend allows zero participants, enforces draft gate, checks suppressions, and enforces a rolling 10-minute cap", async () => {
  const t = convexTest(schema, modules);

  const fixture = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const activeEvent = await insertEvent(ctx, { orgId: org._id, status: "open" });
    const draftEvent = await insertEvent(ctx, { orgId: org._id, status: "draft" });

    await ctx.db.patch("organizations", org._id, { accentColor: "#0e7490" });

    await ctx.db.insert("participantFields", {
      eventId: activeEvent._id,
      key: "dietary",
      label: "Dietary requirements",
      type: "text",
      filledBy: "participant",
      required: false,
      order: 0,
      answerCount: 0,
      optionAnswerCounts: {},
      optionsRevision: 0,
      updatedAt: Date.now(),
    });

    return { org, user, activeEvent, draftEvent };
  });

  const prepare = (overrides: { eventId?: Id<"events">; orgId?: Id<"organizations"> } = {}) =>
    t.mutation(internal.communications.campaigns.prepareTestSend, {
      eventId: fixture.activeEvent._id,
      orgId: fixture.org._id,
      userId: fixture.user._id,
      toAddress: fixture.user.email,
      testId: crypto.randomUUID(),
      ...overrides,
    });

  await expect(prepare({ eventId: fixture.draftEvent._id })).resolves.toEqual({
    kind: "event-not-public",
  });

  const otherOrgId = await t.run(async (ctx) => (await insertOrganization(ctx))._id);

  await expect(prepare({ orgId: otherOrgId })).resolves.toEqual({ kind: "event-not-found" });

  const expectedReady = {
    kind: "ready",
    eventName: "Test Event",
    contactEmail: null,
    brand: {
      name: "Test Organisation",
      accentColor: "#0e7490",
      iconUrl: null,
      logoUrl: null,
    },
    fields: [{ key: "dietary", label: "Dietary requirements" }],
  };

  for (let count = 0; count < 3; count += 1) {
    expect(await prepare()).toEqual(expectedReady);
  }

  vi.advanceTimersByTime(6 * 60 * 1000);

  for (let count = 0; count < 2; count += 1) {
    expect(await prepare()).toEqual(expectedReady);
  }

  await expect(prepare()).resolves.toEqual({ kind: "rate-limited" });

  vi.advanceTimersByTime(3 * 60 * 1000 + 59 * 1000);

  await expect(prepare()).resolves.toEqual({ kind: "rate-limited" });

  vi.advanceTimersByTime(2000);

  for (let count = 0; count < 3; count += 1) {
    expect((await prepare()).kind).toBe("ready");
  }

  await expect(prepare()).resolves.toEqual({ kind: "rate-limited" });

  vi.advanceTimersByTime(6 * 60 * 1000);

  expect((await prepare()).kind).toBe("ready");

  const campaigns = await t.run(async (ctx) => await ctx.db.query("emailCampaigns").collect());
  expect(campaigns).toHaveLength(0);

  await t.run(async (ctx) => {
    await ctx.db.insert("emailSuppressions", {
      address: fixture.user.email.toLowerCase(),
      reason: "hard_bounce",
    });
  });

  expect(await prepare()).toEqual({ kind: "suppressed", reason: "hard_bounce" });
});

test("prepareTestSend returns org-missing without recording a test send when the organisation is deleted", async () => {
  const t = convexTest(schema, modules);

  const fixture = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });

    await ctx.db.delete("organizations", org._id);

    return { org, user, event };
  });

  await expect(
    t.mutation(internal.communications.campaigns.prepareTestSend, {
      eventId: fixture.event._id,
      orgId: fixture.org._id,
      userId: fixture.user._id,
      toAddress: fixture.user.email,
      testId: crypto.randomUUID(),
    }),
  ).resolves.toEqual({ kind: "org-missing" });

  const recorded = await t.run(async (ctx) => await ctx.db.query("campaignTestSends").collect());

  expect(recorded).toHaveLength(0);
});

test("sendTest translates prepareTestSend failure variants into ConvexError messages at the memberAction boundary", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");

  const t = convexTest(schema, modules);

  const fixture = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const otherOrg = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const draftEvent = await insertEvent(ctx, { orgId: org._id, status: "draft" });
    const foreignEvent = await insertEvent(ctx, { orgId: otherOrg._id, status: "open" });
    const openEvent = await insertEvent(ctx, { orgId: org._id, status: "open" });

    return { user, draftEvent, foreignEvent, openEvent };
  });

  const asAdmin = t.withIdentity({ subject: fixture.user.subject });
  const body = richTextDoc("Hello {{ name }}");
  const logs = captureLogLines();

  await expect(
    asAdmin.action(api.communications.campaignSend.sendTest, {
      eventId: fixture.draftEvent._id,
      subject: "Draft check",
      body,
      testId: crypto.randomUUID(),
    }),
  ).rejects.toThrow("Publish the event before emailing participants");

  await expect(
    asAdmin.action(api.communications.campaignSend.sendTest, {
      eventId: fixture.foreignEvent._id,
      subject: "Foreign event check",
      body,
      testId: crypto.randomUUID(),
    }),
  ).rejects.toThrow("Event not found");

  await t.run(async (ctx) => {
    const now = Date.now();

    for (let count = 0; count < 5; count += 1) {
      await ctx.db.insert("campaignTestSends", { userId: fixture.user._id, sentAt: now - count });
    }
  });

  await expect(
    asAdmin.action(api.communications.campaignSend.sendTest, {
      eventId: fixture.openEvent._id,
      subject: "Over limit",
      body,
      testId: crypto.randomUUID(),
    }),
  ).rejects.toThrow("You've sent too many test emails. Try again in a few minutes.");
  await expect(
    asAdmin.action(api.communications.campaignSend.sendTest, {
      eventId: fixture.openEvent._id,
      subject: "Retry check",
      body,
      testId: "retry",
    }),
  ).rejects.toThrow("Reload the page and try again.");
  expect(logs()).toEqual([]);
});

test("sendTest delivers a branded test email to the admin without writing campaign, delivery, notification, or audit records", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");

  const t = convexTest(schema, modules);

  const fixture = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    await ctx.db.patch("organizations", org._id, { accentColor: "#0e7490" });
    const { user } = await insertAdmin(ctx, org._id);
    await ctx.db.patch("users", user._id, { name: "Olivia Owner" });

    const event = await insertEvent(ctx, {
      orgId: org._id,
      status: "open",
    });

    await ctx.db.patch("events", event._id, { contactEmail: "team@huia.test" });

    await ctx.db.insert("participantFields", {
      eventId: event._id,
      key: "dietary",
      label: "Dietary requirements",
      type: "text",
      filledBy: "participant",
      required: false,
      order: 0,
      answerCount: 0,
      optionAnswerCounts: {},
      optionsRevision: 0,
      updatedAt: Date.now(),
    });

    return { user: { ...user, name: "Olivia Owner" }, event };
  });

  const body: RichTextContent = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Hi {{ name }} ({{ email }}) — ", marks: [{ type: "bold" }] },
          { type: "text", text: "Dietary: {{ dietary }} " },
          {
            type: "text",
            text: "Schedule",
            marks: [{ type: "link", attrs: { href: "https://huia.test/schedule" } }],
          },
        ],
      },
    ],
  };

  await expect(
    t
      .withIdentity({ subject: fixture.user.subject })
      .action(api.communications.campaignSend.sendTest, {
        eventId: fixture.event._id,
        subject: "   ",
        body,
        testId: crypto.randomUUID(),
      }),
  ).rejects.toThrow("A subject is required");

  await expect(
    t
      .withIdentity({ subject: fixture.user.subject })
      .action(api.communications.campaignSend.sendTest, {
        eventId: fixture.event._id,
        subject: "Hello {{ name }}",
        body: { type: "doc", content: [{ type: "paragraph" }] },
        testId: crypto.randomUUID(),
      }),
  ).rejects.toThrow("A message is required");

  await expect(
    t
      .withIdentity({ subject: fixture.user.subject })
      .action(api.communications.campaignSend.sendTest, {
        eventId: fixture.event._id,
        subject: "Hello {{ name }}",
        body: { type: "doc", content: [{ type: "paragraph", text: "Hidden text" }] },
        testId: crypto.randomUUID(),
      }),
  ).rejects.toThrow("Message contains unsupported formatting");

  let deepList: NonNullable<RichTextContent["content"]>[number] = {
    type: "paragraph",
    content: [{ type: "text", text: "Six levels" }],
  };

  for (let level = 0; level < 6; level += 1) {
    deepList = {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: deepList.type === "paragraph" ? [deepList] : [{ type: "paragraph" }, deepList],
        },
      ],
    };
  }

  const deepSent = await t
    .withIdentity({ subject: fixture.user.subject })
    .action(api.communications.campaignSend.sendTest, {
      eventId: fixture.event._id,
      subject: "Nested",
      body: { type: "doc", content: [deepList] },
      testId: crypto.randomUUID(),
    });

  expect(deepSent).toEqual({ status: "sent", to: fixture.user.email });

  const sent = await t
    .withIdentity({ subject: fixture.user.subject })
    .action(api.communications.campaignSend.sendTest, {
      eventId: fixture.event._id,
      subject: "Hello {{ name }}",
      body,
      testId: crypto.randomUUID(),
    });

  expect(sent).toEqual({ status: "sent", to: fixture.user.email });

  const sideEffects = await t.run(async (ctx) => ({
    outbox: await ctx.db.query("devOutbox").collect(),
    campaigns: await ctx.db.query("emailCampaigns").collect(),
    deliveries: await ctx.db.query("emailDeliveries").collect(),
    auditLog: await ctx.db.query("auditLog").collect(),
    notifications: await ctx.db.query("notificationEmailDeliveries").collect(),
  }));

  expect(sideEffects.outbox).toHaveLength(2);
  expect(sideEffects.outbox[1]?.to).toContain(fixture.user.email);
  expect(sideEffects.outbox[1]?.replyTo).toBe("team@huia.test");
  expect(sideEffects.outbox[1]?.subject).toBe(`[Test] Hello ${fixture.user.name}`);
  expect(sideEffects.outbox[1]?.html).toContain(fixture.user.name);
  expect(sideEffects.outbox[1]?.html).toContain(fixture.user.email);
  expect(sideEffects.outbox[1]?.html).toContain("[Dietary requirements]");
  expect(sideEffects.outbox[1]?.html).toContain('href="https://huia.test/schedule"');
  expect(sideEffects.outbox[1]?.html).toContain("rgb(14,116,144)");

  expect(sideEffects.campaigns).toHaveLength(0);
  expect(sideEffects.deliveries).toHaveLength(0);
  expect(sideEffects.auditLog).toHaveLength(0);
  expect(sideEffects.notifications).toHaveLength(0);

  await t.run(async (ctx) => {
    await ctx.db.insert("emailSuppressions", {
      address: fixture.user.email.toLowerCase(),
      reason: "hard_bounce",
    });
  });

  const suppressed = await t
    .withIdentity({ subject: fixture.user.subject })
    .action(api.communications.campaignSend.sendTest, {
      eventId: fixture.event._id,
      subject: "Hello {{ name }}",
      body,
      testId: crypto.randomUUID(),
    });

  expect(suppressed).toEqual({
    status: "suppressed",
    reason: "hard_bounce",
    to: fixture.user.email,
  });

  const outboxAfterSuppressed = await t.run(
    async (ctx) => await ctx.db.query("devOutbox").collect(),
  );

  expect(outboxAfterSuppressed).toHaveLength(2);
});

test("batchSendData includes live select options so campaign variables read renamed labels", async () => {
  const t = convexTest(schema, modules);

  const fixture = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });

    const fieldId = await ctx.db.insert("participantFields", {
      eventId: event._id,
      key: "shirt",
      label: "Shirt",
      type: "select",
      filledBy: "participant",
      required: false,
      options: [{ id: "s", label: "Small" }],
      order: 0,
      answerCount: 1,
      optionAnswerCounts: { s: 1 },
      optionsRevision: 1,
      updatedAt: Date.now(),
    });

    const { registration } = await insertRegistration(ctx, {
      event,
      fieldValues: {
        [fieldId]: {
          labelSnapshot: "Shirt",
          typeSnapshot: "select",
          value: { optionId: "s", label: "S" },
        },
      },
    });

    const campaignId = await ctx.db.insert("emailCampaigns", {
      eventId: event._id,
      subject: "Size: {{ shirt }}",
      fields: [{ _id: fieldId, key: "shirt", label: "Shirt" }],
      status: "sending",
      createdByUserId: user._id,
      recipientCount: 1,
      batchesStarted: 1,
      updatedAt: Date.now(),
    });

    await ctx.db.insert("emailCampaignBodies", {
      eventId: event._id,
      campaignId,
      body: richTextDoc("Your shirt is {{ shirt }}."),
    });

    const deliveryId = await ctx.db.insert("emailDeliveries", {
      campaignId,
      eventId: event._id,
      registrationId: registration._id,
      toAddress: registration.attendeeEmail,
      status: "pending",
      updatedAt: Date.now(),
    });

    return { campaignId, deliveryId };
  });

  const data = await t.query(internal.communications.campaignDispatch.batchSendData, {
    campaignId: fixture.campaignId,
    deliveryIds: [fixture.deliveryId],
  });

  if (!data) throw new Error("Expected batch send data");

  expect(buildVariableMap(itemAt(data.recipients, 0).registration, data.fields)).toMatchObject({
    shirt: "Small",
  });
});

async function sendImmediateCampaign(
  t: TestConvex<typeof schema>,
  eventId: Doc<"events">["_id"],
  subject: string,
) {
  const user = await t.run(async (ctx) => await ctx.db.query("users").first());

  if (!user) throw new Error("Expected a user");

  return await t
    .withIdentity({ subject: user.subject })
    .mutation(api.communications.campaigns.createAndSend, {
      eventId,
      subject,
      body: richTextDoc("See you there"),
    });
}

function readCampaign(t: TestConvex<typeof schema>, campaignId: Doc<"emailCampaigns">["_id"]) {
  return t.run(async (ctx) => await ctx.db.get("emailCampaigns", campaignId));
}

test("an immediate Campaign counts its recipients up front and keeps that count after sending", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
  const { t, event } = await setUpCampaign(2);

  const queued = await sendImmediateCampaign(t, event._id, "Doors open at 6pm");

  expect(queued.emailsQueued).toBe(2);
  expect(await readCampaign(t, queued.campaignId)).toMatchObject({ recipientCount: 2 });

  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(await readCampaign(t, queued.campaignId)).toMatchObject({
    status: "sent",
    recipientCount: 2,
    dispatchedCount: 2,
  });
});

test("a scheduled Campaign queues no emails until it dispatches", async () => {
  const { t, event, user } = await setUpCampaign(2);

  const queued = await t
    .withIdentity({ subject: user.subject })
    .mutation(api.communications.campaigns.createAndSend, {
      eventId: event._id,
      subject: "Reminder",
      body: richTextDoc("See you tomorrow"),
      scheduledFor: Date.now() + 3_600_000,
    });

  const campaign = await t.run(
    async (ctx) => await ctx.db.get("emailCampaigns", queued.campaignId),
  );

  expect(queued.emailsQueued).toBe(0);
  expect(campaign).toMatchObject({ status: "scheduled", recipientCount: 0 });
});

test("an immediate Campaign leaves suppressed addresses out of its recipient count", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
  const { t, event } = await setUpCampaign(2);

  await t.run(
    async (ctx) =>
      await ctx.db.insert("emailSuppressions", {
        address: "participant0@example.com",
        reason: "hard_bounce",
      }),
  );

  const queued = await sendImmediateCampaign(t, event._id, "Doors open at 6pm");

  expect(queued.emailsQueued).toBe(1);

  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(await readCampaign(t, queued.campaignId)).toMatchObject({
    status: "sent",
    recipientCount: 1,
  });
});

test("an address suppressed after dispatch is left out of the final recipient count", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
  const { t, event } = await setUpCampaign(2);

  const queued = await sendImmediateCampaign(t, event._id, "Doors open at 6pm");

  await t.mutation(internal.communications.campaignDispatch.dispatch, {
    campaignId: queued.campaignId,
    cursor: null,
  });
  await t.run(
    async (ctx) =>
      await ctx.db.insert("emailSuppressions", {
        address: "participant1@example.com",
        reason: "complaint",
      }),
  );
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(await readCampaign(t, queued.campaignId)).toMatchObject({
    status: "sent",
    recipientCount: 1,
    dispatchedCount: 1,
  });
});

test("enqueueDeliveries records an expected EmailConfigError on the delivery instead of throwing", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "");
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { t, event, user } = await setUpCampaign(1);

  const { campaignId, deliveryId } = await t.run(async (ctx) => {
    const registration = await ctx.db.query("registrations").first();

    if (!registration) throw new Error("Expected a registration");

    const insertedCampaignId = await ctx.db.insert("emailCampaigns", {
      eventId: event._id,
      subject: "Update",
      fields: [],
      status: "sending",
      createdByUserId: user._id,
      recipientCount: 1,
      batchesStarted: 1,
      updatedAt: Date.now(),
    });

    const id = await ctx.db.insert("emailDeliveries", {
      campaignId: insertedCampaignId,
      eventId: event._id,
      registrationId: registration._id,
      toAddress: registration.attendeeEmail,
      status: "pending",
      updatedAt: Date.now(),
    });

    return { campaignId: insertedCampaignId, deliveryId: id };
  });

  const result = await t.mutation(internal.communications.campaignDispatch.enqueueDeliveries, {
    campaignId,
    emails: [
      {
        deliveryId,
        toAddress: "participant0@example.com",
        subject: "Update",
        html: "<p>Update</p>",
        replyTo: null,
      },
    ],
  });

  expect(result).toEqual({ staleDeliveryIds: [] });
  expect(loggedLines(logged)).toContainEqual(
    expect.objectContaining({
      message:
        "Campaign email could not be queued. Check the logged reason and the Resend dashboard.",
      deliveryId,
      operation: "prepareEmail",
      reason: "TransportNotConfigured",
    }),
  );

  const delivery = await t.run(async (ctx) => await ctx.db.get("emailDeliveries", deliveryId));

  expect(delivery).toMatchObject({
    status: "failed",
    error: "Email delivery is not configured",
  });
});

test("enqueueDeliveries fails the deliveries of deleted registrations and sends one Campaign failure notice", async () => {
  const { t, event, campaignId } = await setUpCampaign(2);

  await t.mutation(internal.communications.campaignDispatch.dispatch, { campaignId, cursor: null });
  const deliveries = await deliveriesFor(t, campaignId);

  await t.run(async (ctx) => {
    await ctx.db.insert("notifications", {
      orgId: event.orgId,
      enabledEvents: ["campaign.failed"],
      connection: { channel: "discord", webhookUrl: "https://discord.com/api/webhooks/1/token" },
      verification: { kind: "none" },
      updatedAt: Date.now(),
    });

    for (const delivery of deliveries)
      await ctx.db.delete("registrations", delivery.registrationId);
  });

  await t.mutation(internal.communications.campaignDispatch.enqueueDeliveries, {
    campaignId,
    emails: deliveries.map((delivery) => ({
      deliveryId: delivery._id,
      toAddress: delivery.toAddress,
      subject: "Event update",
      html: "<p>Update</p>",
      replyTo: null,
    })),
  });

  const failed = { status: "failed", error: "Participant no longer registered" };

  expect(await deliveriesFor(t, campaignId)).toMatchObject([failed, failed]);

  const notices = await t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").take(100)).filter((job) =>
      job.name.endsWith("delivery:deliver"),
    ),
  );

  expect(notices).toMatchObject([{ args: [{ kind: "campaign.failed" }] }]);
});

test("sendBatch isolates an enqueueDeliveries defect to its recipient, finishes the batch, and rethrows", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { t, event, user } = await setUpCampaign(2);

  const { campaignId, failingDeliveryId, healthyDeliveryId } = await t.run(async (ctx) => {
    const registrations = await ctx.db.query("registrations").take(2);
    const [first, second] = registrations;

    if (!first || !second) throw new Error("Expected two registrations");

    await ctx.db.insert("emailSuppressions", {
      address: second.attendeeEmail.toLowerCase(),
      reason: "hard_bounce",
    });

    const insertedCampaignId = await ctx.db.insert("emailCampaigns", {
      eventId: event._id,
      subject: "Update",
      fields: [],
      status: "sending",
      dispatchStartedAt: Date.now(),
      createdByUserId: user._id,
      recipientCount: 2,
      batchesStarted: 1,
      updatedAt: Date.now(),
    });

    await ctx.db.insert("emailCampaignBodies", {
      campaignId: insertedCampaignId,
      eventId: event._id,
      body: richTextDoc("Hello"),
    });

    const firstDeliveryId = await ctx.db.insert("emailDeliveries", {
      campaignId: insertedCampaignId,
      eventId: event._id,
      registrationId: first._id,
      toAddress: first.attendeeEmail,
      status: "pending",
      updatedAt: Date.now(),
    });

    const secondDeliveryId = await ctx.db.insert("emailDeliveries", {
      campaignId: insertedCampaignId,
      eventId: event._id,
      registrationId: second._id,
      toAddress: second.attendeeEmail,
      status: "pending",
      updatedAt: Date.now(),
    });

    await ctx.db.patch("emailCampaigns", insertedCampaignId, {
      activeBatch: {
        number: 0,
        deliveryIds: [firstDeliveryId, secondDeliveryId],
        nextCursor: null,
      },
    });

    return {
      campaignId: insertedCampaignId,
      failingDeliveryId: firstDeliveryId,
      healthyDeliveryId: secondDeliveryId,
    };
  });

  await expect(
    t.action(internal.communications.campaignSend.sendBatch, {
      campaignId,
      batchNumber: 0,
      deliveryIds: [failingDeliveryId, healthyDeliveryId],
    }),
  ).rejects.toThrow("resend");
  expect(loggedLines(logged)).toEqual([
    expect.objectContaining({
      message: "Campaign email could not be queued",
      campaignId,
      deliveryId: failingDeliveryId,
      errorMessages: [expect.stringContaining("resend")],
    }),
  ]);

  expect((await readCampaign(t, campaignId))?.activeBatch).toBeUndefined();

  const [failedDelivery, healthyDelivery] = await t.run(async (ctx) => [
    await ctx.db.get("emailDeliveries", failingDeliveryId),
    await ctx.db.get("emailDeliveries", healthyDeliveryId),
  ]);

  expect(failedDelivery).toMatchObject({ status: "failed", error: "Send failed" });
  expect(healthyDelivery).toMatchObject({ status: "suppressed" });
});

test("sendTest rejects with a clear ConvexError when email delivery is not configured", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "");
  const { t, event, user } = await setUpCampaign(0);
  const logs = captureLogLines();

  await expect(
    t.withIdentity({ subject: user.subject }).action(api.communications.campaignSend.sendTest, {
      eventId: event._id,
      subject: "Hello",
      body: richTextDoc("Hello"),
      testId: crypto.randomUUID(),
    }),
  ).rejects.toThrow("Email delivery is not configured");
  expect(logs()).toEqual([
    expect.objectContaining({ errorTag: "EmailConfigError", operation: "sendCampaignTest" }),
  ]);
});

test("a batch that cannot be sent because email is not configured is logged once with its campaign", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "");
  const { t, campaignId } = await setUpCampaign(2);

  await t.mutation(internal.communications.campaignDispatch.dispatch, { campaignId, cursor: null });

  const deliveries = await deliveriesFor(t, campaignId);
  const logs = captureLogLines();

  await t.action(internal.communications.campaignSend.sendBatch, {
    campaignId,
    batchNumber: 1,
    deliveryIds: deliveries.map((delivery) => delivery._id),
  });

  expect(logs()).toEqual([
    {
      level: "error",
      message: expect.stringContaining("Set RESEND_API_KEY"),
      campaignId,
      emailsNotSent: 2,
    },
  ]);
});

test("a queued delivery whose email record is gone is logged with its campaign, and the sweep logs a count", async () => {
  const { t, campaignId } = await setUpCampaign(1);

  await t.mutation(internal.communications.campaignDispatch.dispatch, { campaignId, cursor: null });

  const delivery = itemAt(await deliveriesFor(t, campaignId), 0);

  await t.run(async (ctx) => {
    const devOutboxId = await ctx.db.insert("devOutbox", {
      from: "tickets@events.local",
      to: "participant0@example.com",
      subject: "Event update",
      html: "<p>Update</p>",
      status: "queued",
      idempotencyKey: "campaign-delivery:lost",
    });

    await ctx.db.delete("devOutbox", devOutboxId);
    await ctx.db.patch("emailDeliveries", delivery._id, { status: "queued", devOutboxId });
  });

  vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);

  const logs = captureLogLines();

  await t.mutation(internal.communications.campaignDispatch.reconcileQueuedDeliveries, {});
  await t.mutation(internal.communications.campaignDispatch.reconcileQueuedDeliveries, {});

  expect(logs()).toEqual([
    {
      level: "error",
      message: expect.stringContaining("its email record is missing"),
      campaignId,
      deliveryId: delivery._id,
    },
    expect.objectContaining({ level: "info", deliveriesUpdated: 1 }),
  ]);
});

test("sendTest retried with the same testId sends one email and spends one rate-limit slot", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");

  const t = convexTest(schema, modules);

  const fixture = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });

    return { user, event };
  });

  const asAdmin = t.withIdentity({ subject: fixture.user.subject });
  const testId = crypto.randomUUID();

  const send = {
    eventId: fixture.event._id,
    subject: "Retry check",
    body: richTextDoc("Hello {{ name }}"),
    testId,
  };

  await asAdmin.action(api.communications.campaignSend.sendTest, send);
  await asAdmin.action(api.communications.campaignSend.sendTest, send);

  const { outbox, slots } = await t.run(async (ctx) => ({
    outbox: await ctx.db.query("devOutbox").collect(),
    slots: await ctx.db.query("campaignTestSends").collect(),
  }));

  expect(outbox).toHaveLength(1);
  expect(slots).toHaveLength(1);

  await t.run(async (ctx) => {
    for (let count = 0; count < 4; count += 1) {
      await ctx.db.insert("campaignTestSends", {
        userId: fixture.user._id,
        testId: crypto.randomUUID(),
        sentAt: Date.now(),
      });
    }
  });

  await expect(asAdmin.action(api.communications.campaignSend.sendTest, send)).resolves.toEqual({
    status: "sent",
    to: fixture.user.email,
  });
  await expect(
    asAdmin.action(api.communications.campaignSend.sendTest, {
      ...send,
      testId: crypto.randomUUID(),
    }),
  ).rejects.toThrow("You've sent too many test emails. Try again in a few minutes.");
});

test("sendTest with a testId already used for another event sends and spends a slot", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");

  const t = convexTest(schema, modules);

  const fixture = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const first = await insertEvent(ctx, { orgId: org._id, status: "open" });
    const second = await insertEvent(ctx, { orgId: org._id, status: "open" });

    return { user, first, second };
  });

  const asAdmin = t.withIdentity({ subject: fixture.user.subject });
  const testId = crypto.randomUUID();
  const send = { subject: "Retry check", body: richTextDoc("Hello"), testId };

  await asAdmin.action(api.communications.campaignSend.sendTest, {
    ...send,
    eventId: fixture.first._id,
  });
  await asAdmin.action(api.communications.campaignSend.sendTest, {
    ...send,
    eventId: fixture.second._id,
  });

  const { outbox, slots } = await t.run(async (ctx) => ({
    outbox: await ctx.db.query("devOutbox").collect(),
    slots: await ctx.db.query("campaignTestSends").collect(),
  }));

  expect(outbox).toHaveLength(2);
  expect(slots.map((slot) => slot.eventId)).toEqual([fixture.first._id, fixture.second._id]);
});

function useDevOutbox() {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
}

function renderedEmails(deliveries: Doc<"emailDeliveries">[]) {
  return deliveries.map((delivery) => ({
    deliveryId: delivery._id,
    toAddress: delivery.toAddress,
    subject: "Event update",
    html: "<p>Update</p>",
    replyTo: null,
  }));
}

function outboxRecipients(t: TestConvex<typeof schema>) {
  return t.run(async (ctx) =>
    (await ctx.db.query("devOutbox").take(1000)).map((email) => email.to),
  );
}

test("a batch hands off all its emails in one transaction that writes the campaign once", async () => {
  useDevOutbox();
  const { t, campaignId } = await setUpCampaign(100);

  await t.mutation(internal.communications.campaignDispatch.dispatch, { campaignId, cursor: null });

  const deliveries = await deliveriesFor(t, campaignId);

  const handOff = await t.run(async (ctx) => {
    const recorded = recordDatabaseAccess(ctx);
    await runMutationHandler(enqueueDeliveries, recorded.ctx, {
      campaignId,
      emails: renderedEmails(deliveries),
    });

    return recorded.access;
  });

  expect(handOff.writes.filter((write) => write.table === "emailCampaigns")).toHaveLength(1);
  expect(await outboxRecipients(t)).toHaveLength(100);
  expect(await readCampaign(t, campaignId)).toMatchObject({ dispatchedCount: 100 });
  expect(
    (await deliveriesFor(t, campaignId)).every((delivery) => delivery.status === "queued"),
  ).toBe(true);
});

test("a Resend rejection in the middle of a batch fails only that email and hands off the rest", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { t, campaignId } = await setUpCampaign(3);

  registerResend(t);

  vi.spyOn(Resend.prototype, "sendEmail").mockRejectedValueOnce(
    new Error("Subject is required when not using a template"),
  );
  await t.mutation(internal.communications.campaignDispatch.dispatch, { campaignId, cursor: null });

  const deliveries = await deliveriesFor(t, campaignId);

  await t.run(
    async (ctx) => await ctx.db.delete("registrations", itemAt(deliveries, 0).registrationId),
  );

  const result = await t.mutation(internal.communications.campaignDispatch.enqueueDeliveries, {
    campaignId,
    emails: renderedEmails(deliveries),
  });

  expect(result).toEqual({ staleDeliveryIds: [] });
  expect(await deliveriesFor(t, campaignId)).toMatchObject([
    { status: "failed", error: "Participant no longer registered" },
    { status: "failed", error: "Send failed" },
    { status: "queued", resendEmailId: expect.any(String) },
  ]);
  expect(await readCampaign(t, campaignId)).toMatchObject({ dispatchedCount: 1 });
});

test("handing off a batch again sends no email twice and counts none twice", async () => {
  useDevOutbox();
  const { t, campaignId } = await setUpCampaign(3);

  await t.mutation(internal.communications.campaignDispatch.dispatch, { campaignId, cursor: null });

  const emails = renderedEmails(await deliveriesFor(t, campaignId));

  await t.mutation(internal.communications.campaignDispatch.enqueueDeliveries, {
    campaignId,
    emails,
  });
  await t.mutation(internal.communications.campaignDispatch.enqueueDeliveries, {
    campaignId,
    emails,
  });

  expect(await outboxRecipients(t)).toHaveLength(3);
  expect(await readCampaign(t, campaignId)).toMatchObject({ dispatchedCount: 3 });
});

test("a batch that was sending during the deploy still hands off its emails one at a time", async () => {
  useDevOutbox();
  const { t, campaignId } = await setUpCampaign(2);

  await t.mutation(internal.communications.campaignDispatch.dispatch, { campaignId, cursor: null });

  const [first, second] = renderedEmails(await deliveriesFor(t, campaignId));

  if (!first || !second) throw new Error("Expected two rendered emails");

  const { enqueueDelivery } = internal.communications.campaignDispatch;

  expect(await t.mutation(enqueueDelivery, first)).toEqual({ kind: "done" });
  expect(await t.mutation(enqueueDelivery, first)).toEqual({ kind: "done" });
  expect(await t.mutation(enqueueDelivery, { ...second, toAddress: "old@example.com" })).toEqual({
    kind: "stale",
  });

  expect(await outboxRecipients(t)).toEqual([first.toAddress]);
  expect(await readCampaign(t, campaignId)).toMatchObject({ dispatchedCount: 1 });
});

test("webhooks for emails already handed off do not conflict with handing off the rest", async () => {
  useDevOutbox();
  const { t, campaignId } = await setUpCampaign(4);

  await t.mutation(internal.communications.campaignDispatch.dispatch, { campaignId, cursor: null });

  const deliveries = await deliveriesFor(t, campaignId);
  const handedOff = deliveries.slice(0, 2);

  await t.run(async (ctx) => {
    for (const [index, delivery] of handedOff.entries()) {
      await ctx.db.patch("emailDeliveries", delivery._id, {
        status: "queued",
        resendEmailId: emailId(`email_${index}`),
        updatedAt: Date.now(),
      });
    }
  });

  const handOff = await t.run(async (ctx) => {
    const recorded = recordDatabaseAccess(ctx);
    await runMutationHandler(enqueueDeliveries, recorded.ctx, {
      campaignId,
      emails: renderedEmails(deliveries.slice(2)),
    });

    return recorded.access;
  });

  const webhooks: DatabaseAccess = { reads: [], writes: [] };

  for (const [index] of handedOff.entries()) {
    const webhook = await t.run(async (ctx) => {
      const recorded = recordDatabaseAccess(ctx);
      await runMutationHandler(handleEmailEvent, recorded.ctx, {
        id: emailId(`email_${index}`),
        event: resendEvent("email.delivered"),
      });

      return recorded.access;
    });

    webhooks.writes.push(...webhook.writes);
  }

  expect(webhooks.writes).toHaveLength(2);
  expect(conflictingWrites(handOff, webhooks)).toEqual([]);
});

/** The first send is still scheduled when recovery runs, so it and the resumed one both run. */
test("recovery during a late send emails every participant exactly once", async () => {
  useDevOutbox();
  const { t, campaignId } = await setUpCampaign(250);

  await t.mutation(internal.communications.campaignDispatch.dispatch, { campaignId, cursor: null });
  await stallCampaign(t, campaignId);
  captureLogLines();

  await t.mutation(internal.communications.campaignDispatch.recoverStalledCampaigns, {});
  await t.mutation(internal.communications.campaignDispatch.recoverStalledCampaigns, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const recipients = await outboxRecipients(t);

  expect(recipients).toHaveLength(250);
  expect(new Set(recipients).size).toBe(250);
  expect(await readCampaign(t, campaignId)).toMatchObject({
    status: "sent",
    dispatchedCount: 250,
  });
});

test("recovery sends the rest of a batch whose sender died partway, without repeating an email", async () => {
  useDevOutbox();
  const { t, campaignId } = await setUpCampaign(3);

  await t.mutation(internal.communications.campaignDispatch.dispatch, { campaignId, cursor: null });

  const handedOff = itemAt(await deliveriesFor(t, campaignId), 0);

  await t.mutation(internal.communications.campaignDispatch.enqueueDeliveries, {
    campaignId,
    emails: renderedEmails([handedOff]),
  });
  await killScheduledSend(t);
  await stallCampaign(t, campaignId);
  captureLogLines();

  await t.mutation(internal.communications.campaignDispatch.recoverStalledCampaigns, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect((await outboxRecipients(t)).toSorted((a, b) => a.localeCompare(b))).toEqual([
    "participant0@example.com",
    "participant1@example.com",
    "participant2@example.com",
  ]);
  expect(await readCampaign(t, campaignId)).toMatchObject({ status: "sent", dispatchedCount: 3 });
});

/** Seeds a sending Campaign whose body repeats a text Participant Field's answer `repeats` times, with one Participant per answer. */
async function setUpAnswerCampaign(
  answers: string[],
  repeats: number,
  options?: Parameters<typeof convexTest>[2],
) {
  const t = convexTest(schema, modules, options);

  const campaignId = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id });

    const fieldId = await ctx.db.insert("participantFields", {
      eventId: event._id,
      key: "note",
      label: "Note",
      type: "textarea",
      filledBy: "participant",
      required: false,
      order: 0,
      answerCount: answers.length,
      optionAnswerCounts: {},
      optionsRevision: 1,
      updatedAt: Date.now(),
    });

    for (const [index, answer] of answers.entries()) {
      await insertRegistration(ctx, {
        event,
        email: `participant${index}@example.com`,
        fieldValues: {
          [fieldId]: { labelSnapshot: "Note", typeSnapshot: "textarea", value: answer },
        },
      });
    }

    const insertedCampaignId = await ctx.db.insert("emailCampaigns", {
      eventId: event._id,
      subject: "Event update",
      fields: [{ _id: fieldId, key: "note", label: "Note" }],
      status: "scheduled",
      createdByUserId: user._id,
      recipientCount: 0,
      batchesStarted: 0,
      updatedAt: Date.now(),
    });

    await ctx.db.insert("emailCampaignBodies", {
      campaignId: insertedCampaignId,
      eventId: event._id,
      body: richTextDoc("{{ note }} ".repeat(repeats)),
    });

    return insertedCampaignId;
  });

  await t.mutation(internal.communications.campaignDispatch.dispatch, {
    campaignId,
    cursor: null,
  });

  return { t, campaignId, deliveries: await deliveriesFor(t, campaignId) };
}

function sendBatchFor(
  t: TestConvex<typeof schema>,
  campaignId: Doc<"emailCampaigns">["_id"],
  deliveries: Doc<"emailDeliveries">[],
) {
  return t.action(internal.communications.campaignSend.sendBatch, {
    campaignId,
    batchNumber: 1,
    deliveryIds: deliveries.map((delivery) => delivery._id),
  });
}

test("a chunk that fails on its last email rolls back, and the fallback sends every email once", async () => {
  useDevOutbox();

  /** The dev outbox schedules two simulated events per email, so a chunk of three exceeds this limit only when its last email is added, while each email alone fits. */
  const { t, campaignId, deliveries } = await setUpAnswerCampaign(["One", "Two", "Three"], 1, {
    transactionLimits: { functionsScheduled: 5 },
  });

  await sendBatchFor(t, campaignId, deliveries);

  const recipients = await outboxRecipients(t);

  expect(recipients.toSorted()).toEqual([
    "participant0@example.com",
    "participant1@example.com",
    "participant2@example.com",
  ]);
  expect(
    (await deliveriesFor(t, campaignId)).every((delivery) => delivery.status === "queued"),
  ).toBe(true);
  expect(await readCampaign(t, campaignId)).toMatchObject({ status: "sent", dispatchedCount: 3 });
});

test("an email too large to store fails alone, and its neighbours are sent once", async () => {
  useDevOutbox();
  vi.spyOn(console, "error").mockImplementation(() => {});

  /** 600 copies of a 2,000-character answer render past the 1 MiB document limit, so that email gets its own chunk and storing it throws. */
  const { t, campaignId, deliveries } = await setUpAnswerCampaign(
    ["Short note", "x".repeat(2000), "Another note"],
    600,
  );

  await expect(sendBatchFor(t, campaignId, deliveries)).rejects.toThrow("too large");

  expect((await outboxRecipients(t)).toSorted()).toEqual([
    "participant0@example.com",
    "participant2@example.com",
  ]);
  expect(await deliveriesFor(t, campaignId)).toMatchObject([
    { status: "queued" },
    { status: "failed", error: "Send failed" },
    { status: "queued" },
  ]);
  expect(await readCampaign(t, campaignId)).toMatchObject({ status: "sent", dispatchedCount: 2 });
});

test("a send retried after part of its batch was handed off sends each remaining email once", async () => {
  useDevOutbox();

  const { t, campaignId, deliveries } = await setUpAnswerCampaign(
    ["One", "Two", "Three", "Four", "Five"],
    1,
  );

  /** The first chunk committed before the action died. */
  await t.mutation(internal.communications.campaignDispatch.enqueueDeliveries, {
    campaignId,
    emails: renderedEmails(deliveries.slice(0, 2)),
  });
  await sendBatchFor(t, campaignId, deliveries);
  await sendBatchFor(t, campaignId, deliveries);

  const recipients = await outboxRecipients(t);

  expect(recipients).toHaveLength(5);
  expect(new Set(recipients).size).toBe(5);
  expect(await readCampaign(t, campaignId)).toMatchObject({ status: "sent", dispatchedCount: 5 });
});

/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import type { EmailEvent, EmailId } from "@convex-dev/resend";
import { convexTest, type TestConvex } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import { nextOutboxStatus } from "@/convex/dev/outbox";
import {
  insertEvent,
  insertOrganization,
  insertAdmin,
  insertRegistration,
  richTextDoc,
} from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

const STALLED_BATCH_MS = 30 * 60 * 1000;

function emailId(value: string): EmailId {
  // SAFETY: Resend's EmailId is a branded string; the test only needs the component's wire shape.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Resend's EmailId is a branded string; the test only needs the component's wire shape.
  return value as EmailId;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

async function setUpCampaign(recipientCount: number) {
  const t = convexTest(schema, modules);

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
      body: richTextDoc("Hello {{ name }}"),
      fields: [],
      status: "scheduled",
      createdByUserId: seededAdmin._id,
      recipientCount: 0,
      batchesStarted: 0,
      updatedAt: Date.now(),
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
    event: await ctx.db.get("events", event._id),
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

test("a stalled batch fails pending deliveries and advances the campaign", async () => {
  const { t, campaignId } = await setUpCampaign(2);

  await t.mutation(internal.communications.campaignDispatch.dispatch, {
    campaignId,
    cursor: null,
  });
  await t.run(
    async (ctx) =>
      await ctx.db.patch("emailCampaigns", campaignId, {
        updatedAt: Date.now() - STALLED_BATCH_MS - 60_000,
      }),
  );

  await t.mutation(internal.communications.campaignDispatch.recoverStalledCampaigns, {});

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

test("send-now rejects a campaign that is already sending", async () => {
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
});

test("send-now moves a scheduled campaign to sending", async () => {
  const { t, campaignId, user } = await setUpCampaign(1);

  await t
    .withIdentity({ subject: user.subject })
    .mutation(api.communications.campaigns.sendScheduledNow, { campaignId });

  const campaign = await t.run(async (ctx) => await ctx.db.get("emailCampaigns", campaignId));
  expect(campaign?.status).toBe("sending");
  expect(campaign?.scheduledFor).toBeUndefined();
});

test("cancel rejects a campaign that is already sending", async () => {
  const { t, campaignId, user } = await setUpCampaign(1);

  await t.mutation(internal.communications.campaignDispatch.dispatch, {
    campaignId,
    cursor: null,
  });

  await expect(
    t
      .withIdentity({ subject: user.subject })
      .mutation(api.communications.campaigns.cancelScheduled, { campaignId }),
  ).rejects.toThrow("Only a scheduled campaign can be cancelled");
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

test("prepareTestSend allows zero participants, enforces draft gate, checks suppressions, and rate limits", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);

  const fixture = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const activeEvent = await insertEvent(ctx, { orgId: org._id, status: "accepting" });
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
      updatedAt: Date.now(),
    });

    return { org, user, activeEvent, draftEvent };
  });

  await expect(
    t.mutation(internal.communications.campaigns.prepareTestSend, {
      eventId: fixture.draftEvent._id,
      orgId: fixture.org._id,
      userId: fixture.user._id,
      toAddress: fixture.user.email,
    }),
  ).rejects.toThrow("Publish the event before emailing participants");

  for (let count = 0; count < 5; count += 1) {
    const prepared = await t.mutation(internal.communications.campaigns.prepareTestSend, {
      eventId: fixture.activeEvent._id,
      orgId: fixture.org._id,
      userId: fixture.user._id,
      toAddress: fixture.user.email,
    });

    expect(prepared).toEqual({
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
    });
  }

  await expect(
    t.mutation(internal.communications.campaigns.prepareTestSend, {
      eventId: fixture.activeEvent._id,
      orgId: fixture.org._id,
      userId: fixture.user._id,
      toAddress: fixture.user.email,
    }),
  ).rejects.toThrow("You've sent too many test emails");

  const campaigns = await t.run(async (ctx) => await ctx.db.query("emailCampaigns").collect());
  expect(campaigns).toHaveLength(0);

  await t.run(async (ctx) => {
    await ctx.db.insert("emailSuppressions", {
      address: fixture.user.email.toLowerCase(),
      reason: "hard_bounce",
    });
  });

  const suppressed = await t.mutation(internal.communications.campaigns.prepareTestSend, {
    eventId: fixture.activeEvent._id,
    orgId: fixture.org._id,
    userId: fixture.user._id,
    toAddress: fixture.user.email,
  });

  expect(suppressed).toEqual({ kind: "suppressed", reason: "hard_bounce" });
});

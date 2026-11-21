/// <reference types="vite/client" />
import type { EmailEvent, EmailId } from "@convex-dev/resend";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import { emailSuppressionAddress } from "@/convex/lib/emailSuppressions";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
  type TestConvexApp,
} from "@/convex/test/huiaFixtures";
import { personIndexFields } from "@/convex/lib/tablePages";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-16T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function emailId(value: string): EmailId {
  // SAFETY: Resend's EmailId is a branded string; the test only needs the component's wire shape.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Resend's EmailId is a branded string; the test only needs the component's wire shape.
  return value as EmailId;
}

function eventData(to: string | string[]) {
  const timestamp = new Date().toISOString();

  return {
    email_id: "email_1",
    created_at: timestamp,
    from: "tickets@events.local",
    to,
    subject: "Event update",
  };
}

function bouncedEvent(to: string | string[], type: string): EmailEvent {
  return {
    type: "email.bounced",
    created_at: new Date().toISOString(),
    data: {
      ...eventData(to),
      bounce: { type, subType: "General", message: "Mailbox does not exist" },
    },
  };
}

function complainedEvent(to: string): EmailEvent {
  return { type: "email.complained", created_at: new Date().toISOString(), data: eventData(to) };
}

async function suppressions(t: TestConvexApp) {
  return await t.run(async (ctx) => await ctx.db.query("emailSuppressions").take(20));
}

async function outboxEmails(t: TestConvexApp) {
  return await t.run(async (ctx) => await ctx.db.query("devOutbox").take(20));
}

async function suppress(
  t: TestConvexApp,
  address: string,
  reason: Doc<"emailSuppressions">["reason"],
) {
  await t.run(async (ctx) => {
    await ctx.db.insert("emailSuppressions", { address, reason });
  });
}

test("a recipient is keyed by its lowercased bare address", () => {
  expect(emailSuppressionAddress("Ana Smith <Ana@Example.COM>")).toBe("ana@example.com");
  expect(emailSuppressionAddress("  Ana@Example.com ")).toBe("ana@example.com");
});

test("a permanent bounce or a complaint suppresses the address, and the first reason stays", async () => {
  const t = convexTest(schema, modules);

  await t.mutation(internal.communications.campaignDispatch.handleEmailEvent, {
    id: emailId("email_1"),
    event: bouncedEvent("Ana <Ana@Example.com>", "Permanent"),
  });
  await t.mutation(internal.communications.campaignDispatch.handleEmailEvent, {
    id: emailId("email_2"),
    event: complainedEvent("ana@example.com"),
  });
  await t.mutation(internal.communications.campaignDispatch.handleEmailEvent, {
    id: emailId("email_3"),
    event: complainedEvent("ben@example.com"),
  });

  expect(
    (await suppressions(t)).map(({ address, reason, resendEmailId }) => ({
      address,
      reason,
      resendEmailId,
    })),
  ).toEqual([
    { address: "ana@example.com", reason: "hard_bounce", resendEmailId: "email_1" },
    { address: "ben@example.com", reason: "complaint", resendEmailId: "email_3" },
  ]);
});

test("a transient or undetermined bounce leaves the address sendable", async () => {
  const t = convexTest(schema, modules);

  for (const type of ["Transient", "Undetermined"]) {
    await t.mutation(internal.communications.campaignDispatch.handleEmailEvent, {
      id: emailId(`email_${type}`),
      event: bouncedEvent(["ana@example.com"], type),
    });
  }

  expect(await suppressions(t)).toEqual([]);
});

test("a confirmation resend to a suppressed address reports why and sends nothing", async () => {
  const t = convexTest(schema, modules);

  const { user, registration } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id });
    const admin = await insertAdmin(ctx, organization._id);
    const seeded = await insertRegistration(ctx, { event, email: "ana@example.com" });

    return { user: admin.user, registration: seeded.registration };
  });

  await suppress(t, "ana@example.com", "complaint");

  const result = await t
    .withIdentity({ subject: user.subject })
    .action(api.registrations.resendConfirmation, { registrationId: registration._id });

  expect(result).toEqual({ status: "suppressed", reason: "complaint" });
  expect(await outboxEmails(t)).toEqual([]);
});

test("Ticket status and refund emails skip suppressed recipients", async () => {
  const t = convexTest(schema, modules);

  const { accessToken, checkoutId } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id });
    const { ticket } = await insertRegistration(ctx, { event, email: "ana@example.com" });
    const now = Date.now();

    const seededCheckoutId = await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: "Ana",
      attendeeEmail: "ana@example.com",
      fieldValues: {},
      amountCents: 1000,
      status: "refunded",
      detail: { kind: "refunded", refundedAt: now },
      submissionKey: "suppressed-refund",
      stripeExpiresAt: now / 1000,
      expiresAt: now,
      updatedAt: now,
    });

    return { accessToken: ticket.accessToken, checkoutId: seededCheckoutId };
  });

  await t.action(internal.communications.emails.sendTicketValidity, {
    accessToken,
    status: "suspended",
    transitionId: "before-suppression",
  });
  await t.action(internal.communications.emails.sendCheckoutRefund, {
    checkoutId,
    outcome: "refunded",
  });

  expect(await outboxEmails(t)).toHaveLength(2);

  await suppress(t, "ana@example.com", "complaint");

  for (const status of ["active", "suspended", "void"] as const) {
    await t.action(internal.communications.emails.sendTicketValidity, {
      accessToken,
      status,
      transitionId: `suppressed-${status}`,
    });
  }

  for (const outcome of ["refunded", "refund_failed"] as const) {
    await t.action(internal.communications.emails.sendCheckoutRefund, { checkoutId, outcome });
  }

  expect(await outboxEmails(t)).toHaveLength(2);
});

test("a campaign skips a suppressed participant without reporting a campaign failure", async () => {
  const t = convexTest(schema, modules);

  const { deliveryId } = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id });
    const { user } = await insertAdmin(ctx, organization._id);
    const { registration } = await insertRegistration(ctx, { event, email: "ana@example.com" });

    const campaignId = await ctx.db.insert("emailCampaigns", {
      eventId: event._id,
      subject: "Event update",
      body: "Hello",
      fields: [],
      status: "sending",
      createdByUserId: user._id,
      recipientCount: 1,
      batchesStarted: 1,
      updatedAt: Date.now(),
    });

    return {
      deliveryId: await ctx.db.insert("emailDeliveries", {
        campaignId,
        eventId: event._id,
        registrationId: registration._id,
        toAddress: "ana@example.com",
        status: "pending",
        updatedAt: Date.now(),
      }),
    };
  });

  await suppress(t, "ana@example.com", "hard_bounce");

  await t.mutation(internal.communications.campaignDispatch.enqueueDelivery, {
    deliveryId,
    toAddress: "ana@example.com",
    subject: "Event update",
    html: "<p>Hello</p>",
    replyTo: null,
  });

  const delivery = await t.run(async (ctx) => await ctx.db.get("emailDeliveries", deliveryId));

  expect(delivery).toMatchObject({
    status: "suppressed",
    error: "Email not sent: this address bounced permanently",
  });
  expect(await outboxEmails(t)).toEqual([]);
  expect(
    await t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").take(20)),
  ).toEqual([]);
});

test("a waitlist email to a suppressed address fails the entry instead of marking it notified", async () => {
  const t = convexTest(schema, modules);

  const entryId = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id });

    return await ctx.db.insert("waitlistEntries", {
      eventId: event._id,
      name: "Ana",
      email: "ana@example.com",
      ...personIndexFields("Ana", "ana@example.com"),
      notificationQueuedAt: 10,
      updatedAt: Date.now(),
    });
  });

  await suppress(t, "ana@example.com", "complaint");

  await t.mutation(internal.waitlist.queueWaitlistOpenEmail, {
    entryId,
    email: "ana@example.com",
    notificationQueuedAt: 10,
    recipientName: "Ana",
    replyTo: null,
    subject: "A spot opened",
    html: "<p>Register now</p>",
  });

  const entry = await t.run(async (ctx) => await ctx.db.get("waitlistEntries", entryId));

  expect(entry?.notifiedAt).toBeUndefined();
  expect(entry?.notificationError).toBe(
    "Email not sent: this address marked an earlier email as spam",
  );
  expect(await outboxEmails(t)).toEqual([]);
});

test("a notification email to a suppressed address fails with the reason", async () => {
  const t = convexTest(schema, modules);

  const notificationId = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return await ctx.db.insert("notifications", {
      orgId: organization._id,
      enabledEvents: [],
      connection: { channel: "email", address: "ops@example.com" },
      verification: { kind: "none" },
      updatedAt: Date.now(),
    });
  });

  await suppress(t, "ops@example.com", "hard_bounce");

  const outcome = await t.action(internal.notifications.emailSend.sendNotificationEmail, {
    notificationId,
    fingerprint: "fingerprint",
    address: "ops@example.com",
    brand: { name: "Huia" },
    content: { kind: "test" },
    seed: { purpose: "notification-test", notificationId, testId: "test_1" },
    emailErrorLabel: "Test email could not be sent",
  });

  expect(outcome).toEqual({
    ok: false,
    status: 0,
    retryAfterMs: 0,
    error: "Email not sent: this address bounced permanently",
  });
  expect(await outboxEmails(t)).toEqual([]);
});

test("the dev mailbox can simulate a permanent bounce that suppresses the address", async () => {
  const t = convexTest(schema, modules);

  const outboxId = await t.run(
    async (ctx) =>
      await ctx.db.insert("devOutbox", {
        from: "tickets@events.local",
        to: "Ana <ana@example.com>",
        subject: "Event update",
        html: "<p>Hello</p>",
        idempotencyKey: "key",
        status: "delivered",
      }),
  );

  await t.mutation(api.dev.outbox.simulateProblem, { outboxId, type: "email.bounced" });

  expect(await t.run(async (ctx) => await ctx.db.get("devOutbox", outboxId))).toMatchObject({
    status: "bounced",
  });
  expect(await suppressions(t)).toMatchObject([
    { address: "ana@example.com", reason: "hard_bounce", devOutboxId: outboxId },
  ]);
});

async function insertQueuedWaitlistEntry(t: TestConvexApp, name: string, email: string) {
  return await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const event = await insertEvent(ctx, { orgId: organization._id, status: "accepting" });

    return await ctx.db.insert("waitlistEntries", {
      eventId: event._id,
      name,
      email,
      ...personIndexFields(name, email),
      notificationQueuedAt: 1000,
      updatedAt: Date.now(),
    });
  });
}

test("a waitlist display name cannot add a second mailbox to the To value", async () => {
  const t = convexTest(schema, modules);
  const entryId = await insertQueuedWaitlistEntry(t, "victim@example.com,", "attacker@example.com");

  await t.action(internal.communications.emails.sendWaitlistOpen, {
    entryId,
    reason: "spot-opened",
  });

  expect((await outboxEmails(t)).map((message) => message.to)).toEqual([
    '"victim@example.com," <attacker@example.com>',
  ]);
});

test("a waitlist notification checks suppression against the stored email, not the display name", async () => {
  const t = convexTest(schema, modules);
  const entryId = await insertQueuedWaitlistEntry(t, "Ana", "attacker@example.com");

  await suppress(t, "attacker@example.com", "complaint");
  await t.action(internal.communications.emails.sendWaitlistOpen, {
    entryId,
    reason: "spot-opened",
  });

  expect(await outboxEmails(t)).toEqual([]);
});

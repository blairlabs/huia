import { NOTIFICATION_LABEL_MAX_CHARS } from "@/shared/limits";
/// <reference types="vite/client" />
import type { EmailEvent, EmailId } from "@convex-dev/resend";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import type { TestConvex } from "convex-test";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { api, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { buildDiscordNotification, parseDiscordWebhookUrl } from "@/shared/notification-discord";
import type { DiscordWebhookPayload } from "@/shared/notification-discord";
import { reserveDiscountUse } from "@/convex/discountCodes";
import {
  NOTIFICATION_EVENT_DEFINITIONS,
  NOTIFICATION_EVENT_GROUPS,
  NOTIFICATION_EVENT_KEYS,
  recommendedNotificationEvents,
} from "@/shared/notification-events";
import type { NotificationEventType } from "@/shared/notification-events";
import { buildNotificationMessage } from "@/convex/notifications/notificationMessage";
import type { NotificationEventSummary } from "@/convex/notifications/notificationMessage";
import { casesHandled } from "@/shared/defects";
import { formatEventSchedule } from "@/shared/event-schedule";
import { notificationFingerprint } from "@/convex/notifications/notificationConnection";
import {
  deriveNotificationEmailDeliveryState,
  transitionNotificationEmailDelivery,
} from "@/convex/notifications/emailDelivery";
import {
  EMAIL_VERIFICATION_MAX_ATTEMPTS,
  EMAIL_VERIFICATION_TTL_MS,
  emailVerificationValue,
  deriveEmailVerificationState,
  transitionEmailVerification,
} from "@/shared/notification-verification";
import type { EmailVerificationState } from "@/shared/notification-verification";
import {
  notificationDeliveryFields,
  deriveNotificationDeliveryState,
  transitionNotificationDelivery,
} from "@/shared/notification-delivery";
import {
  buildPushoverNotification,
  PUSHOVER_ENDPOINT,
  parsePushoverAppToken,
  parsePushoverUserKey,
} from "@/shared/notification-pushover";
import type { PushoverMessage } from "@/shared/notification-pushover";
import { parseNotificationEmailAddress } from "@/shared/notification-email";
import { registerBetterAuth } from "@/convex/test/betterAuth";
import { captureLogLines } from "@/convex/lib/log.testHelper";
import schema from "@/convex/schema";
import { sha256Hex } from "@/convex/lib/sha256";
import {
  insertAdmin,
  insertDiscountCode,
  insertEvent,
  insertOrganization,
  nextSubmissionKey,
  registerVerified,
  joinWaitlistVerified,
  prepareVerified,
} from "@/convex/test/huiaFixtures";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

const DISCORD_URL =
  "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";

const REPLACEMENT_DISCORD_URL = DISCORD_URL.replace("123456789012345678", "987654321098765432");

const PUSHOVER_APP_TOKEN = "a".repeat(30);
const PUSHOVER_USER_KEY = "u".repeat(30);

function emailId(value: string): EmailId {
  // SAFETY: Resend's EmailId is a branded string; the test only needs the component's wire shape.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Resend's EmailId is a branded string; the test only needs the component's wire shape.
  return value as EmailId;
}

function resendEvent(
  type: "email.failed" | "email.bounced" | "email.complained",
  id: EmailId,
  reason = "Mailbox does not exist",
): EmailEvent {
  const created_at = new Date().toISOString();

  const data = {
    email_id: `re_${id}`,
    created_at,
    from: "tickets@events.local",
    to: EMAIL_ADDRESS,
    subject: "Example Organisation: New registration",
  };

  switch (type) {
    case "email.failed":
      return { type, created_at, data: { ...data, failed: { reason } } };
    case "email.bounced":
      return {
        type,
        created_at,
        data: { ...data, bounce: { type: "permanent", message: reason, subType: "mailbox" } },
      };
    case "email.complained":
      return { type, created_at, data };
  }
}

type CapturedRequest = { url: string; body: string };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function captureRequests(): CapturedRequest[] {
  const requests: CapturedRequest[] = [];

  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = input instanceof Request ? input.url : input.toString();
      const body = init?.body ? await new Response(init.body).text() : "";

      requests.push({ url, body });

      return new Response(null, { status: 204 });
    },
  );

  return requests;
}

/** Captures the log lines about a Notification, leaving out those of the confirmation email the same registration sends. */
function captureNotificationLogs() {
  const logs = captureLogLines();

  return () => logs().filter((line) => "notificationId" in line);
}

async function seedEvent(
  t: TestConvex<typeof schema>,
  options: {
    status?: "draft" | "waitlist" | "open" | "closed";
    accentColor?: string;
    ticketPriceCents?: number;
    capacity?: number;
  } = {},
) {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);

    if (options.accentColor) {
      await ctx.db.patch("organizations", org._id, { accentColor: options.accentColor });
    }

    const { user } = await insertAdmin(ctx, org._id);

    const event = await insertEvent(ctx, {
      orgId: org._id,
      slug: "notification-event",
      status: options.status ?? "open",
      ticketPriceCents: options.ticketPriceCents,
      capacity: options.capacity,
    });

    return { orgId: org._id, userId: user._id, identity: { subject: user.subject }, event };
  });
}

async function addTextParticipantField(
  t: TestConvex<typeof schema>,
  eventId: Id<"events">,
): Promise<Id<"participantFields">> {
  return await t.run(
    async (ctx) =>
      await ctx.db.insert("participantFields", {
        eventId,
        key: "dietary",
        label: "Dietary requirements",
        type: "text",
        required: false,
        order: 0,
        optionAnswerCounts: {},
        optionsRevision: 0,
        answerCount: 0,
        updatedAt: Date.now(),
      }),
  );
}

async function createDiscordNotification(
  t: TestConvex<typeof schema>,
  identity: { subject: string },
  events: NotificationEventType[] = ["registration.created"],
  url = DISCORD_URL,
): Promise<Id<"notifications">> {
  return await t.withIdentity(identity).mutation(api.notifications.manage.create, {
    channel: "discord",
    webhookUrl: url,
    enabledEvents: events,
  });
}

async function createPushoverNotification(
  t: TestConvex<typeof schema>,
  identity: { subject: string },
  events: NotificationEventType[] = ["registration.created"],
): Promise<Id<"notifications">> {
  return await t.withIdentity(identity).mutation(api.notifications.manage.create, {
    channel: "pushover",
    appToken: PUSHOVER_APP_TOKEN,
    userKey: PUSHOVER_USER_KEY,
    enabledEvents: events,
  });
}

const EMAIL_ADDRESS = "organiser@example.com";
const REPLACEMENT_EMAIL_ADDRESS = "second@example.com";

function useLocalEmailTransport() {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("RESEND_API_KEY", "");
}

async function createEmailNotification(
  t: TestConvex<typeof schema>,
  identity: { subject: string },
  address = EMAIL_ADDRESS,
  events: NotificationEventType[] = ["registration.created"],
): Promise<Id<"notifications">> {
  const notificationId = await t.withIdentity(identity).mutation(api.notifications.manage.create, {
    channel: "email",
    address,
    enabledEvents: events,
  });

  await t.finishAllScheduledFunctions(() => {});

  return notificationId;
}

async function emailNotification(
  t: TestConvex<typeof schema>,
  notificationId: Id<"notifications">,
) {
  return await t.run(async (ctx) => await ctx.db.get("notifications", notificationId));
}

async function outboxEmails(t: TestConvex<typeof schema>) {
  return await t.run(async (ctx) => await ctx.db.query("devOutbox").collect());
}

async function outboxEmailsTo(t: TestConvex<typeof schema>, to: string) {
  return (await outboxEmails(t)).filter((email) => email.to === to);
}

function outstandingCode(
  notification: { verification: Doc<"notifications">["verification"] } | null,
): string | null {
  const verification = notification?.verification;

  switch (verification?.kind) {
    case "code-sent":
    case "send-failed":
      return verification.code;
    case undefined:
    case "none":
    case "verified":
    case "locked-out":
      return null;
    default:
      return casesHandled(verification);
  }
}

function verificationCode(
  notification: { verification: Doc<"notifications">["verification"] } | null,
): string {
  return outstandingCode(notification) ?? "missing";
}

async function verifyEmailNotification(
  t: TestConvex<typeof schema>,
  identity: { subject: string },
  notificationId: Id<"notifications">,
) {
  const notification = await emailNotification(t, notificationId);
  const code = outstandingCode(notification);

  if (code === null) throw new Error("Expected a verification code");

  const result = await t.withIdentity(identity).mutation(api.notifications.manage.verifyEmail, {
    notificationId,
    code,
  });

  if (!result.ok) throw new Error(result.error);
}

async function notificationRows(t: TestConvex<typeof schema>, orgId: Id<"organizations">) {
  return await t.run((ctx) =>
    ctx.db
      .query("notifications")
      .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
      .take(100),
  );
}

function eventSummary(overrides: Partial<NotificationEventSummary> = {}): NotificationEventSummary {
  return {
    name: "Test Event",
    registeredCount: 1,
    waitlistCount: 0,
    checkedInCount: 0,
    heldCount: 0,
    capacity: 0,
    status: "open",
    ...overrides,
  };
}

test("reversed Event dates do not stop a notification", () => {
  const start = Date.UTC(2026, 10, 18);
  const end = Date.UTC(2026, 10, 11);

  expect(() => formatEventSchedule({ startDate: start, endDate: end })).not.toThrow();
  expect(formatEventSchedule({ startDate: start, endDate: end })).toBe(
    "Wednesday, 18 November 2026",
  );
});

test("long input stays inside Discord's total embed text limit", () => {
  const message = buildNotificationMessage({
    kind: "registration.created",
    person: "N".repeat(4_000),
    event: eventSummary({ name: "E".repeat(4_000), location: "L".repeat(4_000) }),
  });

  const payload = buildDiscordNotification(
    { name: "A".repeat(4_000), accentColor: "#0e7490" },
    message,
  );

  const embed = payload.embeds[0];

  const total = [
    embed.author.name,
    embed.title,
    embed.description,
    embed.footer.text,
    ...embed.fields.flatMap((field) => [field.name, field.value]),
  ].reduce((length, value) => length + value.length, 0);

  expect(total).toBeLessThanOrEqual(6_000);
  expect(embed.fields.every((field) => field.value.length <= 1_024)).toBe(true);
});

test("long input stays inside Pushover's message and title limits", () => {
  const message = buildNotificationMessage({
    kind: "waitlist.joined",
    person: "N".repeat(4_000),
    event: eventSummary({
      name: "E".repeat(4_000),
      location: "L".repeat(4_000),
      registeredCount: 0,
      waitlistCount: 1,
    }),
  });

  const payload = buildPushoverNotification(
    { appToken: PUSHOVER_APP_TOKEN, userKey: PUSHOVER_USER_KEY },
    { name: "A".repeat(4_000) },
    message,
  );

  expect(payload.title.length).toBeLessThanOrEqual(250);
  expect(payload.message.length).toBeLessThanOrEqual(1_024);
  expect(payload.token).toBe(PUSHOVER_APP_TOKEN);
  expect(payload.user).toBe(PUSHOVER_USER_KEY);
});

test("a Pushover message carries the dashboard link", () => {
  const url = "https://app.test/dashboard/events/event1/participants";

  const message = buildNotificationMessage({
    kind: "registration.created",
    person: "Ada Lovelace",
    event: eventSummary(),
    url,
  });

  const payload = buildPushoverNotification(
    { appToken: PUSHOVER_APP_TOKEN, userKey: PUSHOVER_USER_KEY },
    { name: "Test Organisation" },
    message,
  );

  expect(payload.url).toBe(url);
  expect(payload.url_title).toBe("Open dashboard");
});

test("payment dispute notification summary uses sentence case", () => {
  const message = buildNotificationMessage({
    kind: "payment.disputed",
    person: "Ada Lovelace",
    amountCents: 2_500,
    dispute: {
      status: "needs_response",
      checkedInAt: null,
      stripeUrl: "https://dashboard.stripe.com/disputes/dp_123",
    },
  });

  expect(message.summary).toBe("has a payment dispute: response needed.");
});

test("parseDiscordWebhookUrl accepts a real-shaped Discord webhook URL", () => {
  expect(parseDiscordWebhookUrl(`  ${DISCORD_URL}  `)).toBe(DISCORD_URL);
  expect(parseDiscordWebhookUrl(DISCORD_URL.replace("/api/", "/api/v10/"))).toBe(
    DISCORD_URL.replace("/api/", "/api/v10/"),
  );
});

test("parseDiscordWebhookUrl rejects non-Discord and non-webhook URLs", () => {
  expect(parseDiscordWebhookUrl(DISCORD_URL.replace("https://", "http://"))).toBeNull();
  expect(
    parseDiscordWebhookUrl(
      DISCORD_URL.replace("https://discord.com", "https://discord.com.evil.test"),
    ),
  ).toBeNull();
  expect(
    parseDiscordWebhookUrl("https://discord.com/api/users/123456789012345678/token"),
  ).toBeNull();
  expect(parseDiscordWebhookUrl("https://discord.com/api/webhooks/123456789012345678")).toBeNull();
});

test("Pushover credentials must be 30 alphanumeric characters", () => {
  expect(parsePushoverAppToken(` ${PUSHOVER_APP_TOKEN} `)).toBe(PUSHOVER_APP_TOKEN);
  expect(parsePushoverUserKey(PUSHOVER_USER_KEY)).toBe(PUSHOVER_USER_KEY);
  expect(parsePushoverAppToken("short")).toBeNull();
  expect(parsePushoverUserKey("u".repeat(31))).toBeNull();
  expect(parsePushoverAppToken("has-a-dash-in-the-middle-123456")).toBeNull();
});

test("an admin can create a Discord Notification in canonical event order", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { orgId, identity } = await seedEvent(t);

  const notificationId = await t.withIdentity(identity).mutation(api.notifications.manage.create, {
    channel: "discord",
    label: "  Events channel  ",
    webhookUrl: DISCORD_URL,
    enabledEvents: ["waitlist.joined", "registration.created", "registration.created"],
  });

  const [saved] = await notificationRows(t, orgId);

  expect(saved?._id).toBe(notificationId);
  expect(saved?.connection.channel).toBe("discord");
  expect(saved?.label).toBe("Events channel");
  expect(saved?.enabledEvents).toEqual(["registration.created", "waitlist.joined"]);

  const read = await t.withIdentity(identity).query(api.notifications.manage.list, {});
  expect(read[0]?._id).toBe(notificationId);
});

test("an admin can add several Notifications across channels", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { orgId, identity } = await seedEvent(t);

  await createDiscordNotification(t, identity);
  await createDiscordNotification(t, identity, ["waitlist.joined"], REPLACEMENT_DISCORD_URL);
  await createPushoverNotification(t, identity);

  const rows = await notificationRows(t, orgId);
  expect(rows).toHaveLength(3);
  expect(rows.map((row) => row.connection.channel)).toEqual(["discord", "discord", "pushover"]);
});

test("a caller who is not an admin cannot list, create, update, or remove", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { orgId, identity } = await seedEvent(t);
  const notificationId = await createDiscordNotification(t, identity);
  const stranger = { subject: "someone-else" };

  await expect(t.withIdentity(stranger).query(api.notifications.manage.list, {})).rejects.toThrow(
    "You do not have access to this organisation",
  );
  await expect(
    t.withIdentity(stranger).mutation(api.notifications.manage.create, {
      channel: "discord",
      webhookUrl: DISCORD_URL,
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow("You do not have access to this organisation");
  await expect(
    t.withIdentity(stranger).mutation(api.notifications.manage.update, {
      notificationId,
      channel: "discord",
      webhookUrl: REPLACEMENT_DISCORD_URL,
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow("You do not have access to this organisation");
  await expect(
    t.withIdentity(stranger).mutation(api.notifications.manage.remove, { notificationId }),
  ).rejects.toThrow("You do not have access to this organisation");

  const [saved] = await notificationRows(t, orgId);
  expect(saved?.connection.channel === "discord" ? saved.connection.webhookUrl : null).toBe(
    DISCORD_URL,
  );
});

test("create rejects a URL that is not a Discord webhook", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);

  await expect(
    t.withIdentity(identity).mutation(api.notifications.manage.create, {
      channel: "discord",
      webhookUrl: "https://discord.com.evil.test/api/webhooks/123456789012345678/token",
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow("Enter a Discord webhook URL");
});

test("create rejects a Notification with no events", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);

  await expect(
    t.withIdentity(identity).mutation(api.notifications.manage.create, {
      channel: "discord",
      webhookUrl: DISCORD_URL,
      enabledEvents: [],
    }),
  ).rejects.toThrow("Choose at least one notification event");
});

test("create rejects a label longer than the limit instead of truncating it", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);

  await expect(
    t.withIdentity(identity).mutation(api.notifications.manage.create, {
      channel: "discord",
      webhookUrl: DISCORD_URL,
      label: "x".repeat(NOTIFICATION_LABEL_MAX_CHARS + 1),
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow(`Keep the label under ${NOTIFICATION_LABEL_MAX_CHARS} characters`);
});

test("create rejects invalid Pushover credentials", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);

  await expect(
    t.withIdentity(identity).mutation(api.notifications.manage.create, {
      channel: "pushover",
      appToken: "short",
      userKey: PUSHOVER_USER_KEY,
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow("Enter a Pushover application token");

  await expect(
    t.withIdentity(identity).mutation(api.notifications.manage.create, {
      channel: "pushover",
      appToken: PUSHOVER_APP_TOKEN,
      userKey: "short",
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow("Enter a Pushover user key");
});

test("a free registration notifies with only safe fields and the accent colour", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t, { accentColor: "#ff8800" });
  const fieldId = await addTextParticipantField(t, event._id);

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { contactEmail: "organiser-secret@example.com" });
  });

  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["registration.created"]);
  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: { [fieldId]: "vegan-secret-answer" },
  });

  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const request = itemAt(requests, 0);
  const payload: DiscordWebhookPayload = JSON.parse(request.body);

  expect(request.url).toBe(DISCORD_URL);
  expect(payload.username).toBe("Test Organisation");
  expect(payload.embeds[0].description).toContain("Ada Lovelace");
  expect(payload.embeds[0].color).toBe(0xff8800);
  expect(payload.embeds[0].fields.find((field) => field.name === "Event")?.value).toBe(
    "Test Event",
  );
  expect(payload.embeds[0].fields.find((field) => field.name === "Registrations")?.value).toBe("1");

  const ticket = await t.run(async (ctx) => await ctx.db.query("tickets").first());
  expect(ticket?.accessToken).toBeTruthy();

  const sent = JSON.stringify(payload);
  expect(sent).not.toContain("ada@example.com");
  expect(sent).not.toContain("organiser-secret@example.com");
  expect(sent).not.toContain("vegan-secret-answer");
  expect(sent).not.toContain(ticket?.accessToken ?? "missing-ticket-token");
});

test("a disabled event kind schedules no delivery", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);
  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["waitlist.joined"]);
  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });

  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(0);
});

test("a new waitlist join notifies, but a duplicate join does not", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t, { status: "waitlist" });
  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["waitlist.joined"]);

  const first = await joinWaitlistVerified(t, {
    eventSlug: event.slug,
    name: "Grace Hopper",
    email: "grace@example.com",
  });

  expect(first.alreadyJoined).toBe(false);
  await t.finishAllScheduledFunctions(() => {});

  const second = await joinWaitlistVerified(t, {
    eventSlug: event.slug,
    name: "Grace Hopper",
    email: "grace@example.com",
  });

  expect(second.alreadyJoined).toBe(true);
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const payload: DiscordWebhookPayload = JSON.parse(itemAt(requests, 0).body);
  expect(payload.embeds[0].description).toContain("Grace Hopper");
  expect(payload.embeds[0].fields.find((field) => field.name === "Waitlist")?.value).toBe("1");
  expect(JSON.stringify(payload)).not.toContain("grace@example.com");
});

test("a paid checkout completion notifies once", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t, { ticketPriceCents: 2_500 });
  const requests = captureRequests();
  const stripeSessionId = "cs_test_notification_paid";

  await createDiscordNotification(t, identity, ["registration.created"]);
  await t.run(async (ctx) => {
    const now = Date.now();

    await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      fieldValues: {},
      amountCents: event.ticketPriceCents,
      searchText: "",
      status: "pending",
      detail: { kind: "pending", seatHeld: false, discountReserved: false },
      stripeSessionId,
      submissionKey: nextSubmissionKey(),
      stripeExpiresAt: Math.floor(now / 1_000) + 1_800,
      expiresAt: now + 35 * 60 * 1_000,
      updatedAt: now,
    });
  });

  await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const payload: DiscordWebhookPayload = JSON.parse(itemAt(requests, 0).body);
  expect(payload.embeds[0].description).toContain("Ana Ngata");
  expect(payload.embeds[0].fields.find((field) => field.name === "Registrations")?.value).toBe("1");
  expect(JSON.stringify(payload)).not.toContain("ana@example.com");
});

test("a fully discounted checkout registers and notifies once", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t, { ticketPriceCents: 2_500 });
  const requests = captureRequests();

  await t.run(async (ctx) => await insertDiscountCode(ctx, { event, code: "FREE", type: "free" }));
  await createDiscordNotification(t, identity, ["registration.created"]);

  const result = await prepareVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Bea Tane",
    attendeeEmail: "bea@example.com",
    answers: {},
    discountCode: "FREE",
    submissionKey: nextSubmissionKey(),
  });

  expect(result.kind).toBe("registered");
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const payload: DiscordWebhookPayload = JSON.parse(itemAt(requests, 0).body);
  expect(payload.embeds[0].description).toContain("Bea Tane");
});

test("importing registrations schedules no delivery", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);
  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["registration.created"]);

  const result = await t.withIdentity(identity).mutation(api.registrations.importBatch, {
    eventId: event._id,
    rows: [
      {
        rowNumber: 1,
        attendeeName: "Ada Lovelace",
        attendeeEmail: "ada@example.com",
        answers: {},
      },
    ],
    sendConfirmationEmails: false,
  });

  await t.finishAllScheduledFunctions(() => {});

  expect(result.imported).toBe(1);
  expect(requests).toHaveLength(0);
});

test("a rejected fetch does not fail registration and records a failure", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { orgId, identity, event } = await seedEvent(t);

  const fetchMock = vi.fn<typeof fetch>(() => {
    throw new TypeError("network down");
  });

  vi.stubGlobal("fetch", fetchMock);

  await createDiscordNotification(t, identity, ["registration.created"]);

  const [notification] = await notificationRows(t, orgId);
  const logs = captureNotificationLogs();

  await expect(
    registerVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Ada Lovelace",
      attendeeEmail: "ada@example.com",
      answers: {},
    }),
  ).resolves.toBeDefined();

  await t.finishAllScheduledFunctions(() => {});

  const saved = await t.run(async (ctx) =>
    notification ? await ctx.db.get("notifications", notification._id) : null,
  );

  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(logs()).toEqual([
    {
      level: "error",
      message: expect.stringContaining("Gave up delivering a notification"),
      notificationId: notification?._id,
      notificationEvent: "registration.created",
      errorTag: "NotificationUnreachableError",
      operation: "postNotificationJson",
      reason: "NetworkError",
    },
  ]);
  expect(saved?.lastFailure).toEqual({ reason: "unreachable" });
  expect(saved?.lastAttemptAt).toBeTruthy();
  expect(saved?.lastSuccessAt).toBeUndefined();
});

test("a Retry-After over 60 seconds is recorded as rate-limited without a retry", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { orgId, identity, event } = await seedEvent(t);

  const fetchMock = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify({ retry_after: 180 }), {
        status: 429,
        headers: { "retry-after": "180", "content-type": "application/json" },
      }),
    ),
  );

  vi.stubGlobal("fetch", fetchMock);

  await createDiscordNotification(t, identity, ["registration.created"]);

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });

  await t.finishAllScheduledFunctions(() => {});

  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect((await notificationRows(t, orgId))[0]?.lastFailure).toEqual({
    reason: "rate-limited",
    status: 429,
  });
  expect(await pendingDeliveries(t)).toHaveLength(0);
});

test("a result from a replaced URL does not overwrite the new status", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { orgId, identity } = await seedEvent(t);

  const notificationId = await createDiscordNotification(t, identity);
  const [saved] = await notificationRows(t, orgId);

  if (!saved) throw new Error("Expected a saved Notification");

  await t.withIdentity(identity).mutation(api.notifications.manage.update, {
    notificationId,
    channel: "discord",
    webhookUrl: REPLACEMENT_DISCORD_URL,
    enabledEvents: ["registration.created"],
  });

  await t.mutation(internal.notifications.delivery.recordDelivery, {
    notificationId: saved._id,
    fingerprint: notificationFingerprint({ channel: "discord", webhookUrl: DISCORD_URL }),
    outcome: { kind: "delivered" },
  });

  const afterStale = await t.run(async (ctx) => await ctx.db.get("notifications", saved._id));
  expect(afterStale?.lastSuccessAt).toBeUndefined();
  expect(afterStale?.lastAttemptAt).toBeUndefined();

  await t.mutation(internal.notifications.delivery.recordDelivery, {
    notificationId: saved._id,
    fingerprint: notificationFingerprint({
      channel: "discord",
      webhookUrl: REPLACEMENT_DISCORD_URL,
    }),
    outcome: { kind: "delivered" },
  });

  const afterCurrent = await t.run(async (ctx) => await ctx.db.get("notifications", saved._id));
  expect(afterCurrent?.lastSuccessAt).toBeTruthy();
});

test("delivery health follows the latest attempt, whichever outcome is written first", async () => {
  const delivered = { outcome: { kind: "delivered" as const }, attemptedAt: 1_000 };

  const failed = {
    outcome: {
      kind: "failed" as const,
      failure: { reason: "rate-limited" as const, status: 429 },
    },
    attemptedAt: 2_000,
  };

  for (const writes of [
    [delivered, failed],
    [failed, delivered],
  ]) {
    const t = convexTest(schema, modules);
    registerRateLimiter(t);
    const { orgId, identity } = await seedEvent(t);
    const notificationId = await createDiscordNotification(t, identity);

    for (const write of writes) {
      await t.mutation(internal.notifications.delivery.recordDelivery, {
        notificationId,
        fingerprint: notificationFingerprint({ channel: "discord", webhookUrl: DISCORD_URL }),
        ...write,
      });
    }

    expect((await notificationRows(t, orgId))[0]).toMatchObject({
      lastFailure: { reason: "rate-limited", status: 429 },
      lastAttemptAt: 2_000,
      lastSuccessAt: 1_000,
    });
  }
});

test("a Pushover Notification delivers a safe push message", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);
  const fieldId = await addTextParticipantField(t, event._id);
  const requests = captureRequests();

  await createPushoverNotification(t, identity, ["registration.created"]);
  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: { [fieldId]: "vegan-secret-answer" },
  });

  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const payload: PushoverMessage = JSON.parse(itemAt(requests, 0).body);

  expect(itemAt(requests, 0).url).toBe(PUSHOVER_ENDPOINT);
  expect(payload.token).toBe(PUSHOVER_APP_TOKEN);
  expect(payload.user).toBe(PUSHOVER_USER_KEY);
  expect(payload.title).toContain("Test Organisation");
  expect(payload.message).toContain("Ada Lovelace");
  expect(payload.message).toContain("Test Event");
  expect(payload.priority).toBe(0);

  const sent = JSON.stringify(payload);
  expect(sent).not.toContain("ada@example.com");
  expect(sent).not.toContain("vegan-secret-answer");
});

test("a Pushover API error is recorded without exposing credentials", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { orgId, identity, event } = await seedEvent(t);

  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(JSON.stringify({ status: 0, errors: ["user key is invalid"] }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    ),
  );

  await createPushoverNotification(t, identity, ["registration.created"]);
  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });

  await t.finishAllScheduledFunctions(() => {});

  const [notification] = await notificationRows(t, orgId);

  expect(notification?.lastFailure).toEqual({
    reason: "rejected",
    status: 400,
    detail: "user key is invalid",
  });
});

test("multiple Notifications receive only their enabled kinds", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);
  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["registration.created"]);
  await createPushoverNotification(t, identity, ["waitlist.joined"]);

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { status: "waitlist" });
  });

  await joinWaitlistVerified(t, {
    eventSlug: event.slug,
    name: "Grace Hopper",
    email: "grace@example.com",
  });

  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(2);
  expect(requests.map((request) => request.url)).toEqual([DISCORD_URL, PUSHOVER_ENDPOINT]);

  const discord: DiscordWebhookPayload = JSON.parse(itemAt(requests, 0).body);
  const pushover: PushoverMessage = JSON.parse(itemAt(requests, 1).body);

  expect(discord.embeds[0].description).toContain("Ada Lovelace");
  expect(pushover.message).toContain("Grace Hopper");
});

test("removing a Notification stops its deliveries", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);
  const requests = captureRequests();

  const notificationId = await createDiscordNotification(t, identity);

  await t.withIdentity(identity).mutation(api.notifications.manage.remove, { notificationId });
  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });

  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(0);
});

test("sendTest sends the selected Notification's test message", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const requests = captureRequests();

  const notificationId = await createPushoverNotification(t, identity);

  await t
    .withIdentity(identity)
    .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() });

  expect(requests).toHaveLength(1);
  const payload: PushoverMessage = JSON.parse(itemAt(requests, 0).body);

  expect(itemAt(requests, 0).url).toBe(PUSHOVER_ENDPOINT);
  expect(payload.title).toContain("test notification");
  expect(payload.message).toContain("Pushover is connected to Test Organisation");
});

test("sendTest rejects a caller who is not an admin", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createDiscordNotification(t, identity);

  await expect(
    t
      .withIdentity({ subject: "someone-else" })
      .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() }),
  ).rejects.toThrow("You do not have access to this organisation");
});

async function insertNotificationForOtherOrg(
  t: TestConvex<typeof schema>,
): Promise<Id<"notifications">> {
  return await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);

    return await ctx.db.insert("notifications", {
      orgId: org._id,
      enabledEvents: ["registration.created"],
      connection: { channel: "discord", webhookUrl: REPLACEMENT_DISCORD_URL },
      verification: { kind: "none" },
      updatedAt: Date.now(),
    });
  });
}

test("sendTest rejects a Notification from another Organisation", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const otherNotificationId = await insertNotificationForOtherOrg(t);

  await expect(
    t.withIdentity(identity).action(api.notifications.manage.sendTest, {
      notificationId: otherNotificationId,
      testId: crypto.randomUUID(),
    }),
  ).rejects.toThrow("Notification not found");
});

test("a Notification cannot be updated or removed through another Organisation's id", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const otherNotificationId = await insertNotificationForOtherOrg(t);

  await expect(
    t.withIdentity(identity).mutation(api.notifications.manage.update, {
      notificationId: otherNotificationId,
      channel: "discord",
      webhookUrl: DISCORD_URL,
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow("Notification not found");

  await expect(
    t.withIdentity(identity).mutation(api.notifications.manage.remove, {
      notificationId: otherNotificationId,
    }),
  ).rejects.toThrow("Notification not found");
});

test("switching a Notification's channel replaces its connection fields", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { orgId, identity } = await seedEvent(t);

  const notificationId = await createDiscordNotification(t, identity);

  await t.withIdentity(identity).mutation(api.notifications.manage.update, {
    notificationId,
    channel: "pushover",
    appToken: PUSHOVER_APP_TOKEN,
    userKey: PUSHOVER_USER_KEY,
    enabledEvents: ["waitlist.joined"],
  });

  const [saved] = await notificationRows(t, orgId);

  expect(saved?.connection.channel).toBe("pushover");
  expect(saved?.connection.channel === "pushover" ? saved.connection.appToken : null).toBe(
    PUSHOVER_APP_TOKEN,
  );
  expect(Object.keys(saved?.connection ?? {}).toSorted()).toEqual([
    "appToken",
    "channel",
    "userKey",
  ]);
});

test("the per-organisation Notification limit is enforced", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);

  for (let index = 0; index < 20; index += 1) {
    await createDiscordNotification(t, identity);
  }

  await expect(createDiscordNotification(t, identity)).rejects.toThrow(
    "You can add up to 20 notifications",
  );
});

test("the catalogue covers every event once and exposes groups", () => {
  expect(new Set(NOTIFICATION_EVENT_KEYS).size).toBe(NOTIFICATION_EVENT_KEYS.length);
  expect(NOTIFICATION_EVENT_DEFINITIONS.map((definition) => definition.kind).toSorted()).toEqual(
    [...NOTIFICATION_EVENT_KEYS].toSorted(),
  );
  expect(NOTIFICATION_EVENT_GROUPS.flatMap((group) => group.definitions)).toHaveLength(
    NOTIFICATION_EVENT_KEYS.length,
  );
  expect(recommendedNotificationEvents().length).toBeGreaterThan(0);
});

test("a check-in notifies with the checked-in count", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });

  const ticket = await t.run(async (ctx) => await ctx.db.query("tickets").first());

  if (!ticket) throw new Error("Expected a Ticket");

  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["registration.checked_in"]);
  await t.withIdentity(identity).mutation(api.tickets.checkInByTicketId, {
    eventId: event._id,
    ticketId: ticket._id,
  });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const payload: DiscordWebhookPayload = JSON.parse(itemAt(requests, 0).body);

  expect(payload.embeds[0].title).toBe("Checked in");
  expect(payload.embeds[0].description).toContain("Ada Lovelace");
  expect(payload.embeds[0].fields.find((field) => field.name === "Checked in")?.value).toBe("1");
});

test("deleting a registration notifies and frees the spot", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t, { capacity: 1 });

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });

  const reg = await t.run(async (ctx) => await ctx.db.query("registrations").first());

  if (!reg) throw new Error("Expected a Registration");

  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["registration.deleted", "event.space_available"]);
  await t.withIdentity(identity).mutation(api.registrations.remove, {
    registrationId: reg._id,
  });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(2);
  const deleted: DiscordWebhookPayload = JSON.parse(itemAt(requests, 0).body);
  const space: DiscordWebhookPayload = JSON.parse(itemAt(requests, 1).body);

  expect(deleted.embeds[0].title).toBe("Registration deleted");
  expect(deleted.embeds[0].description).toContain("Ada Lovelace");
  expect(space.embeds[0].title).toBe("Space available");
});

test("closing an event notifies", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);
  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["event.closed"]);
  await t.withIdentity(identity).mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "open",
    status: "closed",
  });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const payload: DiscordWebhookPayload = JSON.parse(itemAt(requests, 0).body);
  expect(payload.embeds[0].title).toBe("Registration closed");
});

test("publishing a draft notifies", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t, { status: "draft" });
  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["event.published"]);
  await t.withIdentity(identity).mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "draft",
    status: "open",
  });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const payload: DiscordWebhookPayload = JSON.parse(itemAt(requests, 0).body);
  expect(payload.embeds[0].title).toBe("Event published");
});

test("opening registration from the waitlist notifies", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t, { status: "waitlist" });
  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["event.registration_opened"]);
  await t.withIdentity(identity).mutation(api.events.lifecycle.setStatus, {
    eventId: event._id,
    from: "waitlist",
    status: "open",
  });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const payload: DiscordWebhookPayload = JSON.parse(itemAt(requests, 0).body);
  expect(payload.embeds[0].title).toBe("Registration opened");
});

test("editing an event notifies only when details change", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);
  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["event.updated"]);
  await t.withIdentity(identity).mutation(api.events.edit.update, {
    eventId: event._id,
    name: "Updated Event",
  });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const payload: DiscordWebhookPayload = JSON.parse(itemAt(requests, 0).body);
  expect(payload.embeds[0].title).toBe("Event updated");
});

test("a full event notifies and later frees a spot", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t, { capacity: 1 });
  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["event.full", "event.space_available"]);
  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  let payload: DiscordWebhookPayload = JSON.parse(itemAt(requests, 0).body);
  expect(payload.embeds[0].title).toBe("Event full");

  const reg = await t.run(async (ctx) => await ctx.db.query("registrations").first());

  if (!reg) throw new Error("Expected a Registration");

  await t.withIdentity(identity).mutation(api.registrations.remove, {
    registrationId: reg._id,
  });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(2);
  payload = JSON.parse(itemAt(requests, 1).body);
  expect(payload.embeds[0].title).toBe("Space available");
});

test("a paid checkout notifies with the amount", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t, { ticketPriceCents: 2_500 });
  const requests = captureRequests();
  const stripeSessionId = "cs_test_notification_payment";

  await createDiscordNotification(t, identity, ["payment.received"]);
  await t.run(async (ctx) => {
    const now = Date.now();

    await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      fieldValues: {},
      amountCents: event.ticketPriceCents,
      searchText: "",
      status: "pending",
      detail: { kind: "pending", seatHeld: false, discountReserved: false },
      stripeSessionId,
      submissionKey: nextSubmissionKey(),
      stripeExpiresAt: Math.floor(now / 1_000) + 1_800,
      expiresAt: now + 35 * 60 * 1_000,
      updatedAt: now,
    });
  });

  await t.mutation(internal.checkouts.lifecycle.complete, { stripeSessionId });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const payload: DiscordWebhookPayload = JSON.parse(itemAt(requests, 0).body);
  expect(payload.embeds[0].title).toBe("Payment received");
  expect(payload.embeds[0].description).toContain("paid");
  expect(payload.embeds[0].fields.find((field) => field.name === "Amount")?.value).toContain(
    "25.00",
  );
});

test("refunds notify once and failed refunds are distinguishable", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t, { ticketPriceCents: 2_500 });
  const requests = captureRequests();

  const checkoutId = await t.run(async (ctx) => {
    const now = Date.now();

    return await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: "Ana Ngata",
      attendeeEmail: "ana@example.com",
      fieldValues: {},
      amountCents: 2_500,
      searchText: "",
      status: "refunded",
      detail: { kind: "refunded", refund: { kind: "pending" } },
      stripeSessionId: "cs_test_refund",
      submissionKey: nextSubmissionKey(),
      stripeExpiresAt: Math.floor(now / 1_000) + 1_800,
      expiresAt: now + 35 * 60 * 1_000,
      updatedAt: now,
    });
  });

  await createDiscordNotification(t, identity, ["payment.refunded", "payment.refund_failed"]);
  await t.mutation(internal.checkouts.lifecycle.markRefunded, { checkoutId });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  expect(JSON.parse(itemAt(requests, 0).body).embeds[0].title).toBe("Payment refunded");

  await t.mutation(internal.checkouts.lifecycle.markRefundFailed, { checkoutId });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(2);
  expect(JSON.parse(itemAt(requests, 1).body).embeds[0].title).toBe("Refund failed");
});

test("granting and revoking access notifies", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  registerBetterAuth(t, import.meta.glob("../betterAuth/**/*.ts"));
  const { orgId, identity } = await seedEvent(t);
  const requests = captureRequests();

  const userId = await t.run(
    async (ctx) =>
      await ctx.db.insert("users", {
        subject: "new-admin",
        email: "new-admin@example.com",
        name: "New Admin",
        nameCustomized: true,
        avatarCustomized: false,
        updatedAt: Date.now(),
      }),
  );

  await createDiscordNotification(t, identity, ["membership.granted", "membership.revoked"]);
  await t.withIdentity(identity).mutation(api.memberships.grant, { userId, role: "helper" });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  expect(JSON.parse(itemAt(requests, 0).body).embeds[0].title).toBe("Access granted");
  expect(JSON.parse(itemAt(requests, 0).body).embeds[0].description).toContain("helper access");

  const membership = await t.run(
    async (ctx) =>
      await ctx.db
        .query("memberships")
        .withIndex("by_org_and_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
        .unique(),
  );

  if (!membership) throw new Error("Expected a Membership");

  await t.withIdentity(identity).mutation(api.memberships.revoke, {
    membershipId: membership._id,
  });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(2);
  expect(JSON.parse(itemAt(requests, 1).body).embeds[0].title).toBe("Access revoked");
  expect(JSON.parse(itemAt(requests, 1).body).embeds[0].description).toContain("helper access");
});

test("a scheduled campaign and a finished campaign notify", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);
  const requests = captureRequests();

  const user = await t.run(async (ctx) => await ctx.db.query("users").first());

  if (!user) throw new Error("Expected a user");

  await createDiscordNotification(t, identity, ["campaign.scheduled", "campaign.sent"]);

  const { campaignId } = await t
    .withIdentity(identity)
    .mutation(api.communications.campaigns.createAndSend, {
      eventId: event._id,
      subject: "A scheduled update",
      body: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }],
      },
      scheduledFor: Date.now() + 60_000,
    });

  await t.finishAllScheduledFunctions(() => {});
  expect(requests).toHaveLength(1);
  expect(JSON.parse(itemAt(requests, 0).body).embeds[0].title).toBe("Campaign scheduled");

  await t.run(async (ctx) => {
    await ctx.db.patch("emailCampaigns", campaignId, {
      status: "sending",
      scheduledFor: undefined,
      dispatchFunctionId: undefined,
      dispatchStartedAt: undefined,
      recipientCount: 0,
      batchesStarted: 0,
      activeBatch: undefined,
    });
  });

  await t.mutation(internal.communications.campaignDispatch.dispatch, { campaignId, cursor: null });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(2);
  expect(JSON.parse(itemAt(requests, 1).body).embeds[0].title).toBe("Campaign sent");
});

test("a depleted discount code notifies", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);
  const requests = captureRequests();

  const code = await t.run(
    async (ctx) =>
      await insertDiscountCode(ctx, {
        event,
        code: "LASTONE",
        type: "percent",
        value: 10,
        maxUses: 1,
      }),
  );

  await createDiscordNotification(t, identity, ["discount_code.depleted"]);
  await t.run(async (ctx) => {
    const fresh = await ctx.db.get("discountCodes", code._id);

    if (fresh) await reserveDiscountUse(ctx, fresh);
  });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  expect(JSON.parse(itemAt(requests, 0).body).embeds[0].title).toBe("Discount code used up");
});

test("editing a participant's check-in sends the check-in notification", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });

  const reg = await t.run(async (ctx) => await ctx.db.query("registrations").first());

  if (!reg) throw new Error("Expected a Registration");

  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["registration.checked_in"]);
  await t.withIdentity(identity).mutation(api.registrations.update, {
    registrationId: reg._id,
    attendeeName: reg.attendeeName,
    attendeeEmail: reg.attendeeEmail,
    answers: {},
    checkedIn: true,
  });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  expect(JSON.parse(itemAt(requests, 0).body).embeds[0].title).toBe("Checked in");
});

test("a failed Campaign delivery sends one Campaign failure notice", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });

  const requests = captureRequests();

  const deliveryIds = await t.run(async (ctx) => {
    const user = await ctx.db.query("users").first();
    const reg = await ctx.db.query("registrations").first();

    if (!user || !reg) throw new Error("Expected a user and Registration");

    const now = Date.now();

    const campaignId = await ctx.db.insert("emailCampaigns", {
      eventId: event._id,
      subject: "Venue details",
      fields: [],
      status: "sending",
      createdByUserId: user._id,
      recipientCount: 2,
      batchesStarted: 1,
      updatedAt: now,
    });

    await ctx.db.insert("emailCampaignBodies", {
      campaignId,
      eventId: event._id,
      body: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }],
      },
    });

    return await Promise.all(
      [reg._id, reg._id].map(
        async (registrationId) =>
          await ctx.db.insert("emailDeliveries", {
            campaignId,
            eventId: event._id,
            registrationId,
            toAddress: "ada@example.com",
            status: "pending",
            updatedAt: now,
          }),
      ),
    );
  });

  await createDiscordNotification(t, identity, ["campaign.failed"]);
  await t.mutation(internal.communications.campaignDispatch.failDeliveries, {
    deliveryIds,
    error: "Could not render the email",
  });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  expect(JSON.parse(itemAt(requests, 0).body).embeds[0].title).toBe("Campaign delivery failed");
});

test("importing into a reclaimed last seat sends both space and full notices", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t, { capacity: 1 });
  const requests = captureRequests();

  await t.run(async (ctx) => {
    const now = Date.now();

    await ctx.db.patch("events", event._id, { heldCount: 1 });
    await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: "Held Seat",
      attendeeEmail: "held@example.com",
      fieldValues: {},
      amountCents: 0,
      searchText: "",
      status: "pending",
      detail: { kind: "pending", seatHeld: true, discountReserved: false },
      stripeSessionId: "cs_expired_hold",
      submissionKey: nextSubmissionKey(),
      stripeExpiresAt: Math.floor(now / 1_000) - 1,
      expiresAt: now - 1_000,
      updatedAt: now,
    });
  });

  await createDiscordNotification(t, identity, ["event.space_available", "event.full"]);
  await t.withIdentity(identity).mutation(api.registrations.importBatch, {
    eventId: event._id,
    rows: [
      {
        rowNumber: 1,
        attendeeName: "Ada Lovelace",
        attendeeEmail: "ada@example.com",
        answers: {},
      },
    ],
    sendConfirmationEmails: false,
  });
  await t.finishAllScheduledFunctions(() => {});

  const titles = requests.map((request) => {
    const payload: DiscordWebhookPayload = JSON.parse(request.body);

    return payload.embeds[0].title;
  });

  expect(titles.toSorted((a, b) => a.localeCompare(b))).toEqual(["Event full", "Space available"]);
});

test("an email Notification verifies its address and delivers only safe facts", async () => {
  useLocalEmailTransport();
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { orgId, identity, event } = await seedEvent(t);
  const fieldId = await addTextParticipantField(t, event._id);

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { contactEmail: "organiser-secret@example.com" });
  });

  const notificationId = await createEmailNotification(t, identity);
  const created = await emailNotification(t, notificationId);

  expect(created?.verification).toMatchObject({
    kind: "code-sent",
    code: expect.stringMatching(/^\d{6}$/u),
    sentAt: expect.any(Number),
  });

  const verificationInbox = await outboxEmailsTo(t, EMAIL_ADDRESS);
  expect(verificationInbox).toHaveLength(1);
  expect(verificationInbox[0]?.to).toBe(EMAIL_ADDRESS);
  expect(verificationInbox[0]?.subject).toContain("Verify your email");
  expect(verificationInbox[0]?.html).toContain(verificationCode(created));
  expect(verificationInbox[0]?.html).toContain(
    "this address was added to notifications for Test Organisation",
  );

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: { [fieldId]: "vegan-secret-answer" },
  });
  await t.finishAllScheduledFunctions(() => {});

  expect(await outboxEmailsTo(t, EMAIL_ADDRESS)).toHaveLength(1);

  await verifyEmailNotification(t, identity, notificationId);

  const verified = await emailNotification(t, notificationId);
  expect(verified?.verification).toMatchObject({
    kind: "verified",
    verifiedAt: expect.any(Number),
  });

  const ticket = await t.run(async (ctx) => await ctx.db.query("tickets").first());

  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Bea Tane",
    attendeeEmail: "bea@example.com",
    answers: { [fieldId]: "vegan-secret-answer" },
  });
  await t.finishAllScheduledFunctions(() => {});

  const emails = await outboxEmailsTo(t, EMAIL_ADDRESS);
  expect(emails).toHaveLength(2);
  const delivered = emails[1];

  if (!delivered) throw new Error("Expected a delivered notification email");

  expect(delivered.to).toBe(EMAIL_ADDRESS);
  expect(delivered.subject).toContain("Test Organisation: New registration");
  expect(delivered.html).toContain("Bea Tane");
  expect(delivered.html).toContain("Test Event");
  expect(delivered.html).toContain("email notifications are on for Test Organisation");

  const sent = `${delivered.subject} ${delivered.html}`;
  expect(sent).not.toContain("bea@example.com");
  expect(sent).not.toContain("ada@example.com");
  expect(sent).not.toContain("organiser@example.com");
  expect(sent).not.toContain("organiser-secret@example.com");
  expect(sent).not.toContain("vegan-secret-answer");
  expect(sent).not.toContain(ticket?.accessToken ?? "missing-ticket-token");

  const [saved] = await notificationRows(t, orgId);
  expect(saved?._id).toBe(notificationId);
  expect(saved?.lastAttemptAt).toBeTruthy();
  expect(saved?.lastSuccessAt).toBeTruthy();
  expect(saved?.lastFailure).toBeUndefined();

  const deliveries = await t.run(
    async (ctx) => await ctx.db.query("notificationEmailDeliveries").collect(),
  );

  expect(deliveries.map((delivery) => delivery.purpose).toSorted()).toEqual([
    "notification",
    "verification",
  ]);
});

test("list never returns the email verification code", async () => {
  useLocalEmailTransport();
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createEmailNotification(t, identity);

  const [listed] = await t.withIdentity(identity).query(api.notifications.manage.list, {});
  const stored = await emailNotification(t, notificationId);

  expect(listed?._id).toBe(notificationId);
  expect(listed?.verification).not.toHaveProperty("code");
  expect(stored?.verification).toMatchObject({
    kind: "code-sent",
    code: expect.stringMatching(/^\d{6}$/u),
  });
});

test("a Resend failure event is recorded on the email Notification", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createEmailNotification(t, identity);
  const resendEmailId = emailId("email_notification_failure");

  await t.mutation(internal.notifications.emailDelivery.recordSent, {
    notificationId,
    fingerprint: notificationFingerprint({ channel: "email", address: EMAIL_ADDRESS }),
    purpose: "notification",
    resendEmailId,
  });

  const logs = captureLogLines();

  await t.mutation(internal.communications.campaignDispatch.handleEmailEvent, {
    id: resendEmailId,
    event: resendEvent("email.failed", resendEmailId),
  });
  expect(logs()).toEqual([
    {
      level: "error",
      message: expect.stringContaining("Resend accepted an email but could not send it"),
      resendEmailId,
      resendId: `re_${resendEmailId}`,
      reason: "Mailbox does not exist",
    },
  ]);

  const saved = await emailNotification(t, notificationId);
  expect(saved?.lastFailure).toEqual({
    reason: "email-failed",
    detail: "Mailbox does not exist",
  });
  expect(saved?.lastAttemptAt).toBeTruthy();
});

test("a failed verification email event is recorded on the Notification", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createEmailNotification(t, identity);
  const resendEmailId = emailId("email_verification_failure");

  await t.mutation(internal.notifications.emailDelivery.recordSent, {
    notificationId,
    fingerprint: notificationFingerprint({ channel: "email", address: EMAIL_ADDRESS }),
    purpose: "verification",
    resendEmailId,
  });

  await t.mutation(internal.communications.campaignDispatch.handleEmailEvent, {
    id: resendEmailId,
    event: resendEvent("email.bounced", resendEmailId, "No such mailbox"),
  });

  const saved = await emailNotification(t, notificationId);
  expect(saved?.verification).toMatchObject({
    kind: "send-failed",
    failure: { reason: "email-bounced", detail: "No such mailbox" },
  });
});

test("a failed email delivery is recorded on the Notification", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "");
  vi.stubEnv("RESEND_API_KEY", "");

  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);
  const logs = captureNotificationLogs();
  const notificationId = await createEmailNotification(t, identity);
  const created = await emailNotification(t, notificationId);

  const failure = {
    level: "error",
    notificationId,
    operation: "sendNotificationEmail",
    reason: "NotConfigured",
  };

  expect(created?.verification).toMatchObject({
    kind: "send-failed",
    failure: { reason: "email-not-configured" },
  });
  expect(logs()).toEqual([
    { ...failure, message: expect.stringContaining("verification email could not be sent") },
  ]);

  await verifyEmailNotification(t, identity, notificationId);
  await registerVerified(t, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });
  await t.finishAllScheduledFunctions(() => {});

  const saved = await emailNotification(t, notificationId);
  expect(saved?.lastFailure).toEqual({ reason: "email-not-configured" });
  expect(logs().slice(1)).toEqual([
    {
      ...failure,
      message: expect.stringContaining("Gave up delivering a notification"),
      notificationEvent: "registration.created",
      errorTag: "NotificationEmailError",
    },
  ]);
  expect(saved?.lastAttemptAt).toBeTruthy();
  expect(saved?.lastSuccessAt).toBeUndefined();
});

test("email verification rejects a wrong or expired code", async () => {
  useLocalEmailTransport();
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createEmailNotification(t, identity);
  const created = await emailNotification(t, notificationId);
  const wrongCode = verificationCode(created) === "000000" ? "111111" : "000000";

  await expect(
    t.withIdentity(identity).mutation(api.notifications.manage.verifyEmail, {
      notificationId,
      code: wrongCode,
    }),
  ).resolves.toEqual({ ok: false, error: "That verification code is not correct" });

  if (!created || created.verification.kind !== "code-sent") {
    throw new Error("Expected a verification code");
  }

  const issued = created.verification;

  await t.run(async (ctx) => {
    await ctx.db.patch("notifications", notificationId, {
      verification: {
        kind: "code-sent",
        code: issued.code,
        expiresAt: Date.now() - 1,
        sentAt: issued.sentAt,
        attempts: issued.attempts,
      },
    });
  });

  await expect(
    t.withIdentity(identity).mutation(api.notifications.manage.verifyEmail, {
      notificationId,
      code: verificationCode(created),
    }),
  ).resolves.toEqual({
    ok: false,
    error: "That verification code has expired. Send a new one.",
  });
});

test("email verification locks out repeated wrong guesses", async () => {
  useLocalEmailTransport();
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createEmailNotification(t, identity);
  const created = await emailNotification(t, notificationId);
  const wrongCode = verificationCode(created) === "000000" ? "111111" : "000000";

  for (let attempt = 0; attempt < 4; attempt += 1) {
    await expect(
      t.withIdentity(identity).mutation(api.notifications.manage.verifyEmail, {
        notificationId,
        code: wrongCode,
      }),
    ).resolves.toEqual({ ok: false, error: "That verification code is not correct" });
  }

  await expect(
    t.withIdentity(identity).mutation(api.notifications.manage.verifyEmail, {
      notificationId,
      code: wrongCode,
    }),
  ).resolves.toEqual({
    ok: false,
    error: "Too many incorrect attempts. Send a new code.",
  });

  const locked = await emailNotification(t, notificationId);
  expect(locked?.verification).toEqual({ kind: "locked-out" });

  await expect(
    t.withIdentity(identity).mutation(api.notifications.manage.verifyEmail, {
      notificationId,
      code: verificationCode(created),
    }),
  ).resolves.toEqual({ ok: false, error: "Request a new verification code" });

  await t
    .withIdentity(identity)
    .mutation(api.notifications.manage.resendEmailVerification, { notificationId });
  await t.finishAllScheduledFunctions(() => {});

  const resent = await emailNotification(t, notificationId);
  const emails = await outboxEmailsTo(t, EMAIL_ADDRESS);

  expect(resent?.verification).toMatchObject({
    kind: "code-sent",
    code: expect.stringMatching(/^\d{6}$/u),
  });
  expect(emails).toHaveLength(2);
  expect(emails[1]?.html).toContain(verificationCode(resent));
});

test("each email Notification delivery and test send gets its own email", async () => {
  useLocalEmailTransport();
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity, event } = await seedEvent(t);
  const notificationId = await createEmailNotification(t, identity);

  await verifyEmailNotification(t, identity, notificationId);

  for (const attendeeEmail of ["ada@example.com", "bea@example.com"]) {
    await registerVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Attendee",
      attendeeEmail,
      answers: {},
    });
  }

  await t.finishAllScheduledFunctions(() => {});
  await t
    .withIdentity(identity)
    .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() });
  await t
    .withIdentity(identity)
    .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() });

  const subjects = (await outboxEmailsTo(t, EMAIL_ADDRESS)).map((email) => email.subject);

  expect(subjects.filter((subject) => subject.includes("New registration"))).toHaveLength(2);
  expect(subjects.filter((subject) => subject.includes("test notification"))).toHaveLength(2);
});

test("editing an email Notification keeps verification unless the address changes", async () => {
  useLocalEmailTransport();
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createEmailNotification(t, identity);

  await verifyEmailNotification(t, identity, notificationId);

  await t.withIdentity(identity).mutation(api.notifications.manage.update, {
    notificationId,
    channel: "email",
    address: EMAIL_ADDRESS,
    enabledEvents: ["waitlist.joined"],
  });

  expect((await emailNotification(t, notificationId))?.verification.kind).toBe("verified");

  await t.withIdentity(identity).mutation(api.notifications.manage.update, {
    notificationId,
    channel: "email",
    address: REPLACEMENT_EMAIL_ADDRESS,
    enabledEvents: ["waitlist.joined"],
  });

  const changed = await emailNotification(t, notificationId);
  expect(changed?.verification).toMatchObject({
    kind: "code-sent",
    code: expect.stringMatching(/^\d{6}$/u),
  });

  await t.finishAllScheduledFunctions(() => {});

  const emails = await outboxEmailsTo(t, REPLACEMENT_EMAIL_ADDRESS);
  expect(emails).toHaveLength(1);
  expect(emails[0]?.html).toContain(verificationCode(changed));
});

test("sendTest waits for the email address to be verified", async () => {
  useLocalEmailTransport();
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createEmailNotification(t, identity);

  await expect(
    t
      .withIdentity(identity)
      .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() }),
  ).rejects.toThrow("Verify the email address before sending a test message");

  await verifyEmailNotification(t, identity, notificationId);
  await t
    .withIdentity(identity)
    .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() });

  const emails = await outboxEmailsTo(t, EMAIL_ADDRESS);
  const testEmail = emails.at(-1);

  expect(testEmail?.to).toBe(EMAIL_ADDRESS);
  expect(testEmail?.subject).toContain("test notification");
  expect(testEmail?.html).toContain("Email is connected to Test Organisation");
});

test("notification email addresses are trimmed and must have a domain", () => {
  expect(parseNotificationEmailAddress(`  ${EMAIL_ADDRESS}  `)).toBe(EMAIL_ADDRESS);
  expect(parseNotificationEmailAddress("not-an-address")).toBeNull();
  expect(parseNotificationEmailAddress("person@localhost")).toBeNull();
  expect(parseNotificationEmailAddress("Person <person@example.com>")).toBeNull();
  expect(parseNotificationEmailAddress(`${"a".repeat(250)}@example.com`)).toBeNull();
});

const VERIFICATION_NOW = Date.UTC(2026, 10, 13, 9);

function issuedVerificationState(now = VERIFICATION_NOW): EmailVerificationState {
  return transitionEmailVerification(
    { kind: "awaiting-code" },
    { type: "address-changed", code: "123456", now },
  ).state;
}

function deliveredEvent(id: EmailId): EmailEvent {
  const created_at = new Date(VERIFICATION_NOW).toISOString();

  return {
    type: "email.delivered",
    created_at,
    data: {
      email_id: id,
      created_at,
      from: "tickets@events.local",
      to: EMAIL_ADDRESS,
      subject: "Example Organisation: New registration",
    },
  };
}

test("email verification runs from a fresh code to a verified address", () => {
  const empty = emailVerificationValue({ kind: "awaiting-code" });

  expect(empty).toEqual({ kind: "none" });
  expect(deriveEmailVerificationState({ verification: empty }, VERIFICATION_NOW)).toEqual({
    kind: "awaiting-code",
  });

  const issued = issuedVerificationState();

  expect(issued).toEqual({
    kind: "code-sent",
    code: {
      code: "123456",
      expiresAt: VERIFICATION_NOW + EMAIL_VERIFICATION_TTL_MS,
      sentAt: null,
      attempts: 0,
    },
  });

  const transition = transitionEmailVerification(issued, {
    type: "code-entered",
    code: "123456",
    now: VERIFICATION_NOW + 1_000,
  });

  expect(transition.outcome).toBe("applied");
  expect(transition.state).toEqual({ kind: "verified", verifiedAt: VERIFICATION_NOW + 1_000 });

  const verification = emailVerificationValue(transition.state);

  expect(verification).toEqual({ kind: "verified", verifiedAt: VERIFICATION_NOW + 1_000 });
  expect(deriveEmailVerificationState({ verification }, VERIFICATION_NOW + 1_000)).toEqual({
    kind: "verified",
    verifiedAt: VERIFICATION_NOW + 1_000,
  });
});

test("a wrong verification code records an attempt and keeps the code outstanding", () => {
  const sent = transitionEmailVerification(issuedVerificationState(), {
    type: "email-sent",
    at: VERIFICATION_NOW + 500,
  }).state;

  const transition = transitionEmailVerification(sent, {
    type: "code-entered",
    code: "000000",
    now: VERIFICATION_NOW + 1_000,
  });

  expect(transition).toMatchObject({ outcome: "rejected", reason: "wrong-code" });

  const verification = emailVerificationValue(transition.state);

  expect(verification).toMatchObject({
    kind: "code-sent",
    code: "123456",
    attempts: 1,
    sentAt: VERIFICATION_NOW + 500,
  });
  expect(deriveEmailVerificationState({ verification }, VERIFICATION_NOW + 1_000).kind).toBe(
    "code-sent",
  );
});

test("the last allowed wrong code locks the address out", () => {
  let state = issuedVerificationState();

  for (let attempt = 1; attempt < EMAIL_VERIFICATION_MAX_ATTEMPTS; attempt += 1) {
    const transition = transitionEmailVerification(state, {
      type: "code-entered",
      code: "000000",
      now: VERIFICATION_NOW,
    });

    expect(transition).toMatchObject({ outcome: "rejected", reason: "wrong-code" });
    state = transition.state;
  }

  const locked = transitionEmailVerification(state, {
    type: "code-entered",
    code: "000000",
    now: VERIFICATION_NOW,
  });

  expect(locked).toMatchObject({ outcome: "rejected", reason: "locked-out" });
  expect(locked.state).toEqual({ kind: "locked-out" });

  const verification = emailVerificationValue(locked.state);

  expect(verification).toEqual({ kind: "locked-out" });
  expect(deriveEmailVerificationState({ verification }, VERIFICATION_NOW).kind).toBe("locked-out");
  expect(
    transitionEmailVerification(locked.state, {
      type: "code-entered",
      code: "123456",
      now: VERIFICATION_NOW,
    }),
  ).toMatchObject({ outcome: "rejected", reason: "no-code" });
});

test("an expired code is refused and leaves the outstanding code alone", () => {
  const verification = emailVerificationValue(issuedVerificationState());
  const later = VERIFICATION_NOW + EMAIL_VERIFICATION_TTL_MS + 1;

  expect(deriveEmailVerificationState({ verification }, later).kind).toBe("expired");

  const transition = transitionEmailVerification(
    deriveEmailVerificationState({ verification }, later),
    {
      type: "code-entered",
      code: "123456",
      now: later,
    },
  );

  expect(transition).toMatchObject({ outcome: "rejected", reason: "expired" });
  expect(emailVerificationValue(transition.state)).toMatchObject({
    kind: "code-sent",
    code: "123456",
  });
});

test("resending replaces a locked-out code and leaves a verified address alone", () => {
  const resent = transitionEmailVerification(
    { kind: "locked-out" },
    { type: "code-resent", code: "654321", now: VERIFICATION_NOW + 10 },
  );

  expect(resent.state).toEqual({
    kind: "code-sent",
    code: {
      code: "654321",
      expiresAt: VERIFICATION_NOW + 10 + EMAIL_VERIFICATION_TTL_MS,
      sentAt: null,
      attempts: 0,
    },
  });

  const verified = transitionEmailVerification(
    { kind: "verified", verifiedAt: 123 },
    { type: "code-resent", code: "654321", now: VERIFICATION_NOW + 10 },
  );

  expect(verified).toEqual({ outcome: "ignored", state: { kind: "verified", verifiedAt: 123 } });
});

test("a verified email ignores every event except an address change", () => {
  const verified = { kind: "verified", verifiedAt: 123 } as const;

  for (const event of [
    { type: "code-resent", code: "654321", now: VERIFICATION_NOW },
    { type: "code-entered", code: "654321", now: VERIFICATION_NOW },
    { type: "email-sent", at: VERIFICATION_NOW },
    { type: "send-failed", failure: { reason: "email-not-configured" } },
  ] as const) {
    expect(transitionEmailVerification(verified, event).outcome).toBe("ignored");
  }
});

test("a new connection address discards an earlier verification", () => {
  const changed = transitionEmailVerification(
    { kind: "verified", verifiedAt: 123 },
    { type: "address-changed", code: "654321", now: VERIFICATION_NOW + 10 },
  );

  expect(changed.state).toEqual({
    kind: "code-sent",
    code: {
      code: "654321",
      expiresAt: VERIFICATION_NOW + 10 + EMAIL_VERIFICATION_TTL_MS,
      sentAt: null,
      attempts: 0,
    },
  });
  expect(emailVerificationValue(changed.state)).toMatchObject({
    kind: "code-sent",
    code: "654321",
  });
});

test("a verification email that cannot be sent keeps the code and records the failure", () => {
  const failed = transitionEmailVerification(issuedVerificationState(), {
    type: "send-failed",
    failure: { reason: "email-not-configured" },
  });

  const verification = emailVerificationValue(failed.state);

  expect(deriveEmailVerificationState({ verification }, VERIFICATION_NOW)).toEqual({
    kind: "send-failed",
    code: {
      code: "123456",
      expiresAt: VERIFICATION_NOW + EMAIL_VERIFICATION_TTL_MS,
      sentAt: null,
      attempts: 0,
    },
    failure: { reason: "email-not-configured" },
  });

  const sent = transitionEmailVerification(failed.state, {
    type: "email-sent",
    at: VERIFICATION_NOW + 5,
  });

  expect(sent.state.kind).toBe("code-sent");
  expect(emailVerificationValue(sent.state)).toEqual({
    kind: "code-sent",
    code: "123456",
    expiresAt: VERIFICATION_NOW + EMAIL_VERIFICATION_TTL_MS,
    sentAt: VERIFICATION_NOW + 5,
    attempts: 0,
  });
  expect(
    deriveEmailVerificationState({ verification }, VERIFICATION_NOW + EMAIL_VERIFICATION_TTL_MS + 1)
      .kind,
  ).toBe("send-failed");
  expect(
    transitionEmailVerification(
      { kind: "verified", verifiedAt: 1 },
      { type: "send-failed", failure: { reason: "email-bounced", detail: "Late bounce" } },
    ).state,
  ).toEqual({ kind: "verified", verifiedAt: 1 });
});

test("delivery health is derived from the last attempt and success", () => {
  expect(deriveNotificationDeliveryState({})).toEqual({ kind: "never-attempted" });
  expect(deriveNotificationDeliveryState({ lastAttemptAt: 10, lastSuccessAt: 10 })).toEqual({
    kind: "delivered",
    deliveredAt: 10,
  });
  expect(
    deriveNotificationDeliveryState({
      lastAttemptAt: 20,
      lastSuccessAt: 10,
      lastFailure: { reason: "unreachable" },
    }),
  ).toEqual({
    kind: "failing",
    failure: { reason: "unreachable" },
    attemptedAt: 20,
    deliveredAt: 10,
  });
  expect(deriveNotificationDeliveryState({ lastError: "Could not reach" })).toEqual({
    kind: "failing",
    failure: { legacyError: "Could not reach" },
    attemptedAt: null,
    deliveredAt: null,
  });
});

test("a legacy failure recorded only as text survives being written back unchanged", () => {
  const legacy = { lastAttemptAt: 20, lastSuccessAt: 10, lastError: "Could not reach" };
  const written = notificationDeliveryFields(deriveNotificationDeliveryState(legacy));

  expect(written).toEqual({ ...legacy, lastFailure: undefined });
  expect(deriveNotificationDeliveryState(written)).toEqual(deriveNotificationDeliveryState(legacy));
});

test("a delivered attempt clears the failure and a connection change forgets the history", () => {
  const failing = deriveNotificationDeliveryState({
    lastAttemptAt: 20,
    lastError: "Could not reach",
  });

  expect(
    notificationDeliveryFields(
      transitionNotificationDelivery(failing, {
        type: "failed",
        at: 25,
        failure: { reason: "unreachable" },
      }),
    ),
  ).toEqual({
    lastAttemptAt: 25,
    lastSuccessAt: undefined,
    lastFailure: { reason: "unreachable" },
    lastError: undefined,
  });

  const delivered = transitionNotificationDelivery(failing, { type: "delivered", at: 30 });

  expect(notificationDeliveryFields(delivered)).toEqual({
    lastAttemptAt: 30,
    lastSuccessAt: 30,
    lastFailure: undefined,
    lastError: undefined,
  });

  expect(
    notificationDeliveryFields(
      transitionNotificationDelivery(delivered, { type: "connection-changed" }),
    ),
  ).toEqual({
    lastAttemptAt: undefined,
    lastSuccessAt: undefined,
    lastFailure: undefined,
    lastError: undefined,
  });

  expect(
    transitionNotificationDelivery(delivered, {
      type: "failed",
      at: 40,
      failure: { reason: "unreachable" },
    }),
  ).toEqual({
    kind: "failing",
    failure: { reason: "unreachable" },
    attemptedAt: 40,
    deliveredAt: 30,
  });
});

test("a provider event settles a tracked notification email exactly once", () => {
  const id = emailId("email_delivery_lifecycle");
  const tracked = transitionNotificationEmailDelivery({ kind: "untracked" }, { type: "sent" });

  expect(deriveNotificationEmailDeliveryState(null)).toEqual({ kind: "untracked" });
  expect(tracked).toEqual({ kind: "tracking" });
  expect(
    transitionNotificationEmailDelivery(tracked, {
      type: "provider-event",
      event: { ...deliveredEvent(id), type: "email.delivery_delayed" },
    }),
  ).toEqual({ kind: "tracking" });
  expect(
    transitionNotificationEmailDelivery(tracked, {
      type: "provider-event",
      event: deliveredEvent(id),
    }),
  ).toEqual({ kind: "delivered" });
  expect(
    transitionNotificationEmailDelivery(tracked, {
      type: "provider-event",
      event: resendEvent("email.bounced", id),
    }),
  ).toEqual({
    kind: "failed",
    failure: { reason: "email-bounced", detail: "Mailbox does not exist" },
  });
  expect(
    transitionNotificationEmailDelivery(
      { kind: "untracked" },
      {
        type: "provider-event",
        event: deliveredEvent(id),
      },
    ),
  ).toEqual({ kind: "untracked" });
  expect(transitionNotificationEmailDelivery({ kind: "delivered" }, { type: "sent" })).toEqual({
    kind: "delivered",
  });
  expect(
    transitionNotificationEmailDelivery(
      { kind: "failed", failure: { reason: "email-failed", detail: "Mailbox does not exist" } },
      { type: "provider-event", event: deliveredEvent(id) },
    ),
  ).toEqual({
    kind: "failed",
    failure: { reason: "email-failed", detail: "Mailbox does not exist" },
  });
});

test("a delivered notification email stops being tracked", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createEmailNotification(t, identity);
  const resendEmailId = emailId("email_delivery_delivered");
  const fingerprint = notificationFingerprint({ channel: "email", address: EMAIL_ADDRESS });

  await t.mutation(internal.notifications.emailDelivery.recordSent, {
    notificationId,
    fingerprint,
    purpose: "test",
    resendEmailId,
  });
  await t.mutation(internal.notifications.emailDelivery.recordSent, {
    notificationId,
    fingerprint,
    purpose: "test",
    resendEmailId,
  });

  const tracked = await t.run((ctx) =>
    ctx.db
      .query("notificationEmailDeliveries")
      .withIndex("by_resend_email_id", (q) => q.eq("resendEmailId", resendEmailId))
      .take(10),
  );

  expect(tracked).toHaveLength(1);

  await t.mutation(internal.communications.campaignDispatch.handleEmailEvent, {
    id: resendEmailId,
    event: deliveredEvent(resendEmailId),
  });

  const remaining = await t.run((ctx) =>
    ctx.db
      .query("notificationEmailDeliveries")
      .withIndex("by_resend_email_id", (q) => q.eq("resendEmailId", resendEmailId))
      .take(10),
  );

  expect(remaining).toEqual([]);
  expect((await emailNotification(t, notificationId))?.lastSuccessAt).toBeUndefined();
});

test("sendNotificationEmail propagates unexpected defects instead of swallowing them", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");

  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { orgId } = await seedEvent(t);

  const notificationId = await t.run(
    async (ctx) =>
      await ctx.db.insert("notifications", {
        orgId,
        enabledEvents: ["registration.created"],
        connection: { channel: "email", address: EMAIL_ADDRESS },
        verification: { kind: "verified", verifiedAt: Date.now() },
        updatedAt: Date.now(),
      }),
  );

  await expect(
    t.action(internal.notifications.emailSend.sendNotificationEmail, {
      notificationId,
      fingerprint: notificationFingerprint({ channel: "email", address: EMAIL_ADDRESS }),
      address: EMAIL_ADDRESS,
      brand: { name: "Test Organisation", accentColor: "#0e7490", iconUrl: null, logoUrl: null },
      content: { kind: "test" },
      seed: { purpose: "notification-test", notificationId, testId: "defect-test" },
    }),
  ).rejects.toThrow("resend");
});

test("testTarget reports a missing, invalid, or ready Notification as a kind", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { orgId, identity } = await seedEvent(t);
  const notificationId = await createDiscordNotification(t, identity);
  const otherNotificationId = await insertNotificationForOtherOrg(t);

  const invalidNotificationId = await t.run(
    async (ctx) =>
      await ctx.db.insert("notifications", {
        orgId,
        enabledEvents: ["registration.created"],
        connection: { channel: "discord", webhookUrl: "https://example.com/webhook" },
        verification: { kind: "none" },
        updatedAt: Date.now(),
      }),
  );

  const testTarget = async (id: Id<"notifications">) =>
    await t.query(internal.notifications.manage.testTarget, { orgId, notificationId: id });

  expect(await testTarget(otherNotificationId)).toEqual({ kind: "not-found" });
  expect(await testTarget(invalidNotificationId)).toEqual({ kind: "invalid-connection" });
  expect(await testTarget(notificationId)).toMatchObject({
    kind: "ready",
    notificationId,
    connection: { channel: "discord", webhookUrl: DISCORD_URL },
    verified: true,
  });

  const logs = captureLogLines();

  await expect(
    t.withIdentity(identity).action(api.notifications.manage.sendTest, {
      notificationId: invalidNotificationId,
      testId: crypto.randomUUID(),
    }),
  ).rejects.toThrow("The saved notification connection is invalid. Save it again.");
  expect(logs()).toEqual([]);

  await t.action(internal.notifications.delivery.deliver, {
    notificationId: invalidNotificationId,
    kind: "registration.created",
    message: buildNotificationMessage({ kind: "registration.created", event: eventSummary() }),
    deliveryId: crypto.randomUUID(),
  });
  expect(logs()).toEqual([
    {
      level: "error",
      message: expect.stringContaining("saved connection is no longer valid"),
      notificationId: invalidNotificationId,
      channel: "discord",
    },
  ]);
});

/** Advances fake time in small steps, so a stubbed `fetch` answers before a request timeout fires. */
function advanceFakeTime() {
  vi.advanceTimersByTime(100);
}

async function pendingDeliveries(t: TestConvex<typeof schema>) {
  return await t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").collect()).filter(
      (job) => job.state.kind === "pending" && job.name.includes("notifications/delivery:deliver"),
    ),
  );
}

test("a timeout is recorded without a retry, and a server error is retried in the action", async () => {
  vi.useFakeTimers();

  try {
    const t = convexTest(schema, modules);
    registerRateLimiter(t);
    const { orgId, identity, event } = await seedEvent(t);

    const timedOut = vi.fn<typeof fetch>(() =>
      Promise.reject(new DOMException("The operation timed out", "TimeoutError")),
    );

    vi.stubGlobal("fetch", timedOut);

    await createDiscordNotification(t, identity, ["registration.created"]);
    await registerVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Ada Lovelace",
      attendeeEmail: "ada@example.com",
      answers: {},
    });
    await t.finishAllScheduledFunctions(advanceFakeTime);

    expect(timedOut).toHaveBeenCalledTimes(1);
    expect((await notificationRows(t, orgId))[0]?.lastFailure).toEqual({ reason: "unreachable" });

    const unavailable = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(null, { status: 503 })),
    );

    vi.stubGlobal("fetch", unavailable);

    await registerVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Grace Hopper",
      attendeeEmail: "grace@example.com",
      answers: {},
    });
    await t.finishAllScheduledFunctions(advanceFakeTime);

    expect(unavailable).toHaveBeenCalledTimes(3);
    expect((await notificationRows(t, orgId))[0]?.lastFailure).toEqual({
      reason: "provider-error",
      status: 503,
    });
    expect(await pendingDeliveries(t)).toHaveLength(0);
  } finally {
    vi.useRealTimers();
  }
});

test("a delivery stops retrying when its webhook is replaced during the backoff", async () => {
  vi.useFakeTimers();

  try {
    const t = convexTest(schema, modules);
    registerRateLimiter(t);
    const { identity, event } = await seedEvent(t);
    const notificationId = await createDiscordNotification(t, identity, ["registration.created"]);

    let answeredAt: number | undefined;
    let replacement: Promise<unknown> | undefined;

    const fetchMock = vi.fn<typeof fetch>(() => {
      answeredAt ??= Date.now();

      return Promise.resolve(new Response(null, { status: 503 }));
    });

    vi.stubGlobal("fetch", fetchMock);

    await registerVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Ada Lovelace",
      attendeeEmail: "ada@example.com",
      answers: {},
    });
    await t.finishAllScheduledFunctions(() => {
      if (answeredAt !== undefined && Date.now() >= answeredAt + 1_000) {
        replacement ??= t.withIdentity(identity).mutation(api.notifications.manage.update, {
          notificationId,
          channel: "discord",
          webhookUrl: REPLACEMENT_DISCORD_URL,
          enabledEvents: ["registration.created"],
        });
      }

      advanceFakeTime();
    });
    await replacement;

    expect(replacement).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input] = fetchMock.mock.calls[0] ?? [];

    expect(input instanceof URL ? input.href : input).toBe(DISCORD_URL);
  } finally {
    vi.useRealTimers();
  }
});

test("a retry cancelled during the backoff does not hide a newer successful test send", async () => {
  vi.useFakeTimers();

  try {
    const t = convexTest(schema, modules);
    registerRateLimiter(t);
    const { orgId, identity, event } = await seedEvent(t);
    const notificationId = await createDiscordNotification(t, identity, ["registration.created"]);
    let answeredAt: number | undefined;
    let testSend: Promise<unknown> | undefined;

    const fetchMock = vi.fn<typeof fetch>(() => {
      const status = answeredAt === undefined ? 503 : 204;
      answeredAt ??= Date.now();

      return Promise.resolve(new Response(null, { status }));
    });

    vi.stubGlobal("fetch", fetchMock);

    const unsubscribeAndTest = async () => {
      await t.withIdentity(identity).mutation(api.notifications.manage.update, {
        notificationId,
        channel: "discord",
        webhookUrl: DISCORD_URL,
        enabledEvents: ["waitlist.joined"],
      });
      await t
        .withIdentity(identity)
        .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() });
    };

    await registerVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Ada Lovelace",
      attendeeEmail: "ada@example.com",
      answers: {},
    });
    await t.finishAllScheduledFunctions(() => {
      if (answeredAt !== undefined && Date.now() >= answeredAt + 500) {
        testSend ??= unsubscribeAndTest();
      }

      advanceFakeTime();
    });
    await testSend;

    const [saved] = await notificationRows(t, orgId);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(saved?.lastSuccessAt).toBeDefined();
    expect(saved?.lastFailure).toBeUndefined();
  } finally {
    vi.useRealTimers();
  }
});

test("a failed attempt followed by a successful one records only the delivery", async () => {
  vi.useFakeTimers();

  try {
    const t = convexTest(schema, modules);
    registerRateLimiter(t);
    const { orgId, identity, event } = await seedEvent(t);
    const notificationId = await createDiscordNotification(t, identity, ["registration.created"]);
    const beforeRetry: Array<Doc<"notifications"> | null> = [];

    const fetchMock = vi.fn<typeof fetch>(async () => {
      if (fetchMock.mock.calls.length === 1) return new Response(null, { status: 502 });

      beforeRetry.push(
        await t.run(async (ctx) => await ctx.db.get("notifications", notificationId)),
      );

      return new Response(null, { status: 204 });
    });

    vi.stubGlobal("fetch", fetchMock);

    await registerVerified(t, {
      eventSlug: event.slug,
      attendeeName: "Ada Lovelace",
      attendeeEmail: "ada@example.com",
      answers: {},
    });
    await t.finishAllScheduledFunctions(advanceFakeTime);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(beforeRetry[0]?.lastAttemptAt).toBeUndefined();
    expect(beforeRetry[0]?.lastFailure).toBeUndefined();

    const [saved] = await notificationRows(t, orgId);

    expect(saved?.lastFailure).toBeUndefined();
    expect(saved?.lastSuccessAt).toBeDefined();
  } finally {
    vi.useRealTimers();
  }
});

test("sendTest records and reports a suppressed email address with its reason", async () => {
  useLocalEmailTransport();
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createEmailNotification(t, identity);

  await verifyEmailNotification(t, identity, notificationId);
  await t.run(async (ctx) => {
    await ctx.db.insert("emailSuppressions", { address: EMAIL_ADDRESS, reason: "hard_bounce" });
  });

  await expect(
    t
      .withIdentity(identity)
      .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() }),
  ).rejects.toThrow(
    "This address bounced before, so Huia no longer emails it. Edit the notification to use a different address.",
  );
  expect((await emailNotification(t, notificationId))?.lastFailure).toEqual({
    reason: "email-suppressed-bounce",
  });
});

test("a long Pushover rejection records its detail redacted before it is capped", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { orgId, identity } = await seedEvent(t);
  const providerText = `${"x".repeat(270)} ${PUSHOVER_USER_KEY} is invalid`;

  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(JSON.stringify({ status: 0, errors: [providerText] }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    ),
  );

  const notificationId = await createPushoverNotification(t, identity, ["registration.created"]);

  const sent = t
    .withIdentity(identity)
    .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() });

  await expect(sent).rejects.toThrow(
    "Pushover refused the message (HTTP 400). Edit the notification to check its user key and application token.",
  );
  await expect(sent).rejects.not.toThrow(PUSHOVER_USER_KEY);

  const [notification] = await notificationRows(t, orgId);

  expect(notification?.lastFailure).toEqual({
    reason: "rejected",
    status: 400,
    detail: `${"x".repeat(270)} [Pushover user key] is invalid`.slice(0, 300),
  });
  expect(notification?.lastError).toBeUndefined();
});

test("a bounced verification email is recorded as a structured failure", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createEmailNotification(t, identity);
  const resendEmailId = emailId("email_verification_structured_failure");

  await t.mutation(internal.notifications.emailDelivery.recordSent, {
    notificationId,
    fingerprint: notificationFingerprint({ channel: "email", address: EMAIL_ADDRESS }),
    purpose: "verification",
    resendEmailId,
  });
  await t.mutation(internal.communications.campaignDispatch.handleEmailEvent, {
    id: resendEmailId,
    event: resendEvent("email.bounced", resendEmailId, `No mailbox ${EMAIL_ADDRESS}`),
  });

  const saved = await emailNotification(t, notificationId);
  expect(saved?.verification).toMatchObject({
    kind: "send-failed",
    failure: { reason: "email-bounced", detail: "No mailbox [email address]" },
  });
});

test.each([
  { channel: "Discord", create: createDiscordNotification },
  { channel: "Pushover", create: createPushoverNotification },
])(
  "sendTest retried with the same testId posts the $channel test message once",
  async ({ create }) => {
    const t = convexTest(schema, modules);
    registerRateLimiter(t);
    const { identity } = await seedEvent(t);
    const requests = captureRequests();
    const notificationId = await create(t, identity);
    const testId = crypto.randomUUID();

    await t
      .withIdentity(identity)
      .action(api.notifications.manage.sendTest, { notificationId, testId });
    await t
      .withIdentity(identity)
      .action(api.notifications.manage.sendTest, { notificationId, testId });

    expect(requests).toHaveLength(1);

    await t
      .withIdentity(identity)
      .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() });

    expect(requests).toHaveLength(2);
  },
);

test("sendTest retried after a failed test replays the failure without posting again", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createDiscordNotification(t, identity);
  const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 503 })));
  vi.stubGlobal("fetch", fetchMock);
  const send = { notificationId, testId: crypto.randomUUID() };
  const message = "Discord had a problem (HTTP 503). Wait a few minutes, then send a test message.";

  await expect(
    t.withIdentity(identity).action(api.notifications.manage.sendTest, send),
  ).rejects.toThrow(message);
  await expect(
    t.withIdentity(identity).action(api.notifications.manage.sendTest, send),
  ).rejects.toThrow(message);

  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("sendTest retried with the same testId after the connection changed posts to the new destination", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const requests = captureRequests();
  const notificationId = await createDiscordNotification(t, identity);
  const send = { notificationId, testId: crypto.randomUUID() };

  await t.withIdentity(identity).action(api.notifications.manage.sendTest, send);
  await t.withIdentity(identity).mutation(api.notifications.manage.update, {
    notificationId,
    channel: "discord",
    webhookUrl: REPLACEMENT_DISCORD_URL,
    enabledEvents: ["registration.created"],
  });
  await t.withIdentity(identity).action(api.notifications.manage.sendTest, send);

  expect(requests.map((request) => request.url)).toEqual([DISCORD_URL, REPLACEMENT_DISCORD_URL]);

  const rows = await t.run(async (ctx) => await ctx.db.query("notificationTestSends").collect());

  expect(rows).toHaveLength(2);
  expect(JSON.stringify(rows)).not.toContain("discord.com");
});

test("a failed test send is recorded for replay without the provider's text", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);

  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(JSON.stringify({ status: 0, errors: [`${PUSHOVER_USER_KEY} is invalid`] }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    ),
  );

  const notificationId = await createPushoverNotification(t, identity);

  await expect(
    t
      .withIdentity(identity)
      .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() }),
  ).rejects.toThrow("Pushover refused the message (HTTP 400).");

  const rows = await t.run(async (ctx) => await ctx.db.query("notificationTestSends").collect());

  expect(rows.map((row) => row.outcome)).toEqual([
    { kind: "failed", failure: { reason: "rejected", status: 400 } },
  ]);
});

test("sendTest retried with the same testId after the email address changed emails the new address", async () => {
  useLocalEmailTransport();
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createEmailNotification(t, identity);
  const send = { notificationId, testId: crypto.randomUUID() };

  await verifyEmailNotification(t, identity, notificationId);
  await t.withIdentity(identity).action(api.notifications.manage.sendTest, send);
  await t.withIdentity(identity).mutation(api.notifications.manage.update, {
    notificationId,
    channel: "email",
    address: REPLACEMENT_EMAIL_ADDRESS,
    enabledEvents: ["registration.created"],
  });
  await t.finishAllScheduledFunctions(() => {});
  await verifyEmailNotification(t, identity, notificationId);
  await t.withIdentity(identity).action(api.notifications.manage.sendTest, send);

  for (const address of [EMAIL_ADDRESS, REPLACEMENT_EMAIL_ADDRESS]) {
    const subjects = (await outboxEmailsTo(t, address)).map((email) => email.subject);

    expect(subjects.filter((subject) => subject.includes("test notification"))).toHaveLength(1);
  }
});

test("sendTest retried while the same test is still sending does not post again", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { userId, identity } = await seedEvent(t);
  const requests = captureRequests();
  const notificationId = await createDiscordNotification(t, identity);
  const testId = crypto.randomUUID();

  await t.mutation(internal.notifications.manage.claimTestSend, {
    userId,
    notificationId,
    testId,
    connectionDigest: await sha256Hex(
      notificationFingerprint({ channel: "discord", webhookUrl: DISCORD_URL }),
    ),
  });

  await expect(
    t.withIdentity(identity).action(api.notifications.manage.sendTest, { notificationId, testId }),
  ).rejects.toThrow("The test message is still sending. Check the destination in a moment.");
  expect(requests).toHaveLength(0);
});

test("sendTest refuses a malformed testId and prunes test sends older than an hour", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { userId, identity } = await seedEvent(t);
  const requests = captureRequests();
  const notificationId = await createDiscordNotification(t, identity);

  await expect(
    t
      .withIdentity(identity)
      .action(api.notifications.manage.sendTest, { notificationId, testId: "retry" }),
  ).rejects.toThrow("Reload the page and try again.");
  expect(requests).toHaveLength(0);

  await t.run(async (ctx) => {
    await ctx.db.insert("notificationTestSends", {
      userId,
      notificationId,
      testId: crypto.randomUUID(),
      connectionDigest: await sha256Hex(
        notificationFingerprint({ channel: "discord", webhookUrl: DISCORD_URL }),
      ),
      outcome: { kind: "delivered" },
      createdAt: Date.now() - 61 * 60 * 1000,
    });
  });
  await t
    .withIdentity(identity)
    .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() });

  const rows = await t.run(async (ctx) => await ctx.db.query("notificationTestSends").collect());

  expect(rows.map((row) => row.outcome)).toEqual([{ kind: "delivered" }]);
});

const TEST_SEND_LIMIT_REFUSAL = "You've sent too many test messages. Try again in a few minutes.";

test("sendTest refuses a sixth new test across an Admin's Notifications, then allows one ten minutes later", async () => {
  try {
    vi.setSystemTime(new Date("2026-06-01T00:00:00Z"));
    const t = convexTest(schema, modules);
    registerRateLimiter(t);
    const { identity } = await seedEvent(t);
    const requests = captureRequests();
    const discordId = await createDiscordNotification(t, identity);
    const pushoverId = await createPushoverNotification(t, identity);

    const sendNewTest = async (notificationId: Id<"notifications">) =>
      await t
        .withIdentity(identity)
        .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() });

    const recorded = async () =>
      await t.run(async (ctx) => ({
        testSends: await ctx.db.query("notificationTestSends").collect(),
        notifications: await ctx.db.query("notifications").collect(),
        audit: await ctx.db.query("auditLog").collect(),
      }));

    for (const notificationId of [discordId, discordId, discordId, pushoverId, pushoverId]) {
      await sendNewTest(notificationId);
    }

    const beforeRefusal = await recorded();

    vi.setSystemTime(new Date("2026-06-01T00:09:59Z"));
    await expect(sendNewTest(discordId)).rejects.toThrow(TEST_SEND_LIMIT_REFUSAL);
    await expect(sendNewTest(pushoverId)).rejects.toThrow(TEST_SEND_LIMIT_REFUSAL);
    expect(requests).toHaveLength(5);
    expect(await recorded()).toEqual(beforeRefusal);

    vi.setSystemTime(new Date("2026-06-01T00:10:01Z"));
    await sendNewTest(discordId);
    expect(requests).toHaveLength(6);
  } finally {
    vi.useRealTimers();
  }
});

test("sendTest counts failed tests towards the limit and still replays an earlier test after it", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { identity } = await seedEvent(t);
  const notificationId = await createDiscordNotification(t, identity);

  const fetchMock = vi
    .fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 503 })))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));

  vi.stubGlobal("fetch", fetchMock);

  const sendTest = async (testId: string) =>
    await t
      .withIdentity(identity)
      .action(api.notifications.manage.sendTest, { notificationId, testId });

  const deliveredTestId = crypto.randomUUID();
  const failedTestId = crypto.randomUUID();

  await sendTest(deliveredTestId);

  for (const testId of [failedTestId, ...Array.from({ length: 3 }, () => crypto.randomUUID())]) {
    await expect(sendTest(testId)).rejects.toThrow("Discord had a problem (HTTP 503).");
  }

  await expect(sendTest(crypto.randomUUID())).rejects.toThrow(TEST_SEND_LIMIT_REFUSAL);
  await expect(sendTest(deliveredTestId)).resolves.toBeNull();
  await expect(sendTest(failedTestId)).rejects.toThrow("Discord had a problem (HTTP 503).");
  expect(fetchMock).toHaveBeenCalledTimes(5);

  await t.withIdentity(identity).mutation(api.notifications.manage.update, {
    notificationId,
    channel: "discord",
    webhookUrl: REPLACEMENT_DISCORD_URL,
    enabledEvents: ["registration.created"],
  });
  await expect(sendTest(deliveredTestId)).rejects.toThrow(TEST_SEND_LIMIT_REFUSAL);
  expect(fetchMock).toHaveBeenCalledTimes(5);
});

test("sendTest gives each Admin their own test send limit", async () => {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  const { orgId, identity } = await seedEvent(t);
  const { user: secondAdmin } = await t.run(async (ctx) => await insertAdmin(ctx, orgId));
  const requests = captureRequests();
  const notificationId = await createDiscordNotification(t, identity);

  const sendNewTestAs = async (admin: { subject: string }) =>
    await t
      .withIdentity(admin)
      .action(api.notifications.manage.sendTest, { notificationId, testId: crypto.randomUUID() });

  for (let sent = 0; sent < 5; sent += 1) await sendNewTestAs(identity);

  await expect(sendNewTestAs(identity)).rejects.toThrow(TEST_SEND_LIMIT_REFUSAL);
  await sendNewTestAs({ subject: secondAdmin.subject });
  expect(requests).toHaveLength(6);
});

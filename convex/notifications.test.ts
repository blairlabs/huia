/// <reference types="vite/client" />
import { convexTest, type TestConvex } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { buildDiscordNotification, parseDiscordWebhookUrl } from "./lib/notificationDiscord";
import { formatEventDates } from "./lib/notificationContent";
import { notificationFingerprint } from "./lib/notificationConnection";
import {
  buildPushoverNotification,
  PUSHOVER_ENDPOINT,
  parsePushoverAppToken,
  parsePushoverUserKey,
} from "./lib/notificationPushover";
import schema from "./schema";
import {
  insertAdmin,
  insertDiscountCode,
  insertEvent,
  insertOrganization,
  nextSubmissionKey,
} from "./test/lecternFixtures";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const DISCORD_URL =
  "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";

const REPLACEMENT_DISCORD_URL = DISCORD_URL.replace("123456789012345678", "987654321098765432");

const PUSHOVER_APP_TOKEN = "a".repeat(30);
const PUSHOVER_USER_KEY = "u".repeat(30);

type CapturedRequest = { url: string; body: string };

type DiscordPayload = {
  username: string;
  embeds: Array<{
    color: number;
    description: string;
    fields: Array<{ name: string; value: string }>;
  }>;
};

type PushoverPayload = {
  token: string;
  user: string;
  title: string;
  message: string;
  timestamp: number;
  priority: number;
  url?: string;
  url_title?: string;
};

afterEach(() => {
  vi.unstubAllGlobals();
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

async function seedEvent(
  t: TestConvex<typeof schema>,
  options: {
    status?: "accepting" | "waitlist";
    accentColor?: string;
    ticketPriceCents?: number;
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
      status: options.status ?? "accepting",
      ticketPriceCents: options.ticketPriceCents,
    });

    return { orgId: org._id, identity: { subject: user.subject }, event };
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
        answerCount: 0,
        updatedAt: Date.now(),
      }),
  );
}

async function createDiscordNotification(
  t: TestConvex<typeof schema>,
  identity: { subject: string },
  events: Array<"registration.created" | "waitlist.joined"> = ["registration.created"],
  url = DISCORD_URL,
): Promise<Id<"notifications">> {
  return await t.withIdentity(identity).mutation(api.notifications.create, {
    channel: "discord",
    webhookUrl: url,
    enabledEvents: events,
  });
}

async function createPushoverNotification(
  t: TestConvex<typeof schema>,
  identity: { subject: string },
  events: Array<"registration.created" | "waitlist.joined"> = ["registration.created"],
): Promise<Id<"notifications">> {
  return await t.withIdentity(identity).mutation(api.notifications.create, {
    channel: "pushover",
    appToken: PUSHOVER_APP_TOKEN,
    userKey: PUSHOVER_USER_KEY,
    enabledEvents: events,
  });
}

async function notificationRows(t: TestConvex<typeof schema>, orgId: Id<"organizations">) {
  return await t.run((ctx) =>
    ctx.db
      .query("notifications")
      .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
      .take(100),
  );
}

test("reversed Event dates do not stop a notification", () => {
  const start = Date.UTC(2026, 10, 18);
  const end = Date.UTC(2026, 10, 11);

  expect(() => formatEventDates(start, end)).not.toThrow();
  expect(formatEventDates(start, end)).toBe("Wednesday, 18 November 2026");
});

test("long input stays inside Discord's total embed text limit", () => {
  const payload = buildDiscordNotification(
    { name: "A".repeat(4_000), accentColor: "#0e7490" },
    {
      kind: "registration.created",
      participantName: "N".repeat(4_000),
      name: "E".repeat(4_000),
      location: "L".repeat(4_000),
      registeredCount: 1,
      waitlistCount: 0,
    },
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
  const payload = buildPushoverNotification(
    { appToken: PUSHOVER_APP_TOKEN, userKey: PUSHOVER_USER_KEY },
    { name: "A".repeat(4_000) },
    {
      kind: "waitlist.joined",
      participantName: "N".repeat(4_000),
      name: "E".repeat(4_000),
      location: "L".repeat(4_000),
      registeredCount: 0,
      waitlistCount: 1,
    },
  );

  expect(payload.title.length).toBeLessThanOrEqual(250);
  expect(payload.message.length).toBeLessThanOrEqual(1_024);
  expect(payload.token).toBe(PUSHOVER_APP_TOKEN);
  expect(payload.user).toBe(PUSHOVER_USER_KEY);
});

test("a Pushover message carries the dashboard link", () => {
  const url = "https://app.test/dashboard/events/event1/participants";

  const payload = buildPushoverNotification(
    { appToken: PUSHOVER_APP_TOKEN, userKey: PUSHOVER_USER_KEY },
    { name: "Test Organisation" },
    {
      kind: "registration.created",
      participantName: "Ada Lovelace",
      name: "Test Event",
      registeredCount: 1,
      waitlistCount: 0,
      url,
    },
  );

  expect(payload.url).toBe(url);
  expect(payload.url_title).toBe("Open dashboard");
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
  const { orgId, identity } = await seedEvent(t);

  const notificationId = await t.withIdentity(identity).mutation(api.notifications.create, {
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

  const read = await t.withIdentity(identity).query(api.notifications.list, {});
  expect(read[0]?._id).toBe(notificationId);
});

test("an admin can add several Notifications across channels", async () => {
  const t = convexTest(schema, modules);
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
  const { orgId, identity } = await seedEvent(t);
  const notificationId = await createDiscordNotification(t, identity);
  const stranger = { subject: "someone-else" };

  await expect(t.withIdentity(stranger).query(api.notifications.list, {})).rejects.toThrow(
    "You do not have access to this organisation",
  );
  await expect(
    t.withIdentity(stranger).mutation(api.notifications.create, {
      channel: "discord",
      webhookUrl: DISCORD_URL,
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow("You do not have access to this organisation");
  await expect(
    t.withIdentity(stranger).mutation(api.notifications.update, {
      notificationId,
      channel: "discord",
      webhookUrl: REPLACEMENT_DISCORD_URL,
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow("You do not have access to this organisation");
  await expect(
    t.withIdentity(stranger).mutation(api.notifications.remove, { notificationId }),
  ).rejects.toThrow("You do not have access to this organisation");

  const [saved] = await notificationRows(t, orgId);
  expect(saved?.connection.channel === "discord" ? saved.connection.webhookUrl : null).toBe(
    DISCORD_URL,
  );
});

test("create rejects a URL that is not a Discord webhook", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedEvent(t);

  await expect(
    t.withIdentity(identity).mutation(api.notifications.create, {
      channel: "discord",
      webhookUrl: "https://discord.com.evil.test/api/webhooks/123456789012345678/token",
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow("Enter a Discord webhook URL");
});

test("create rejects a Notification with no events", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedEvent(t);

  await expect(
    t.withIdentity(identity).mutation(api.notifications.create, {
      channel: "discord",
      webhookUrl: DISCORD_URL,
      enabledEvents: [],
    }),
  ).rejects.toThrow("Choose at least one notification event");
});

test("create rejects invalid Pushover credentials", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedEvent(t);

  await expect(
    t.withIdentity(identity).mutation(api.notifications.create, {
      channel: "pushover",
      appToken: "short",
      userKey: PUSHOVER_USER_KEY,
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow("Enter a Pushover application token");

  await expect(
    t.withIdentity(identity).mutation(api.notifications.create, {
      channel: "pushover",
      appToken: PUSHOVER_APP_TOKEN,
      userKey: "short",
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow("Enter a Pushover user key");
});

test("a free registration notifies with only safe fields and the accent colour", async () => {
  const t = convexTest(schema, modules);
  const { identity, event } = await seedEvent(t, { accentColor: "#ff8800" });
  const fieldId = await addTextParticipantField(t, event._id);

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { contactEmail: "organiser-secret@example.com" });
  });

  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["registration.created"]);
  await t.mutation(api.registrations.register, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: { [fieldId]: "vegan-secret-answer" },
  });

  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const [request] = requests;
  const payload: DiscordPayload = JSON.parse(request.body);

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
  const { identity, event } = await seedEvent(t);
  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["waitlist.joined"]);
  await t.mutation(api.registrations.register, {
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
  const { identity, event } = await seedEvent(t, { status: "waitlist" });
  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["waitlist.joined"]);

  const first = await t.mutation(api.waitlist.join, {
    eventSlug: event.slug,
    name: "Grace Hopper",
    email: "grace@example.com",
  });

  expect(first.alreadyJoined).toBe(false);
  await t.finishAllScheduledFunctions(() => {});

  const second = await t.mutation(api.waitlist.join, {
    eventSlug: event.slug,
    name: "Grace Hopper",
    email: "grace@example.com",
  });

  expect(second.alreadyJoined).toBe(true);
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const payload: DiscordPayload = JSON.parse(requests[0].body);
  expect(payload.embeds[0].description).toContain("Grace Hopper");
  expect(payload.embeds[0].fields.find((field) => field.name === "Waitlist")?.value).toBe("1");
  expect(JSON.stringify(payload)).not.toContain("grace@example.com");
});

test("a paid checkout completion notifies once", async () => {
  const t = convexTest(schema, modules);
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
      status: "pending",
      seatHeld: false,
      stripeSessionId,
      submissionKey: nextSubmissionKey(),
      stripeExpiresAt: Math.floor(now / 1_000) + 1_800,
      expiresAt: now + 35 * 60 * 1_000,
      updatedAt: now,
    });
  });

  await t.mutation(internal.checkouts.complete, { stripeSessionId });
  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const payload: DiscordPayload = JSON.parse(requests[0].body);
  expect(payload.embeds[0].description).toContain("Ana Ngata");
  expect(payload.embeds[0].fields.find((field) => field.name === "Registrations")?.value).toBe("1");
  expect(JSON.stringify(payload)).not.toContain("ana@example.com");
});

test("a fully discounted checkout registers and notifies once", async () => {
  const t = convexTest(schema, modules);
  const { identity, event } = await seedEvent(t, { ticketPriceCents: 2_500 });
  const requests = captureRequests();

  await t.run(async (ctx) => await insertDiscountCode(ctx, { event, code: "FREE", type: "free" }));
  await createDiscordNotification(t, identity, ["registration.created"]);

  const result = await t.mutation(internal.checkouts.prepare, {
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
  const payload: DiscordPayload = JSON.parse(requests[0].body);
  expect(payload.embeds[0].description).toContain("Bea Tane");
});

test("importing registrations schedules no delivery", async () => {
  const t = convexTest(schema, modules);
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
  const { orgId, identity, event } = await seedEvent(t);

  const fetchMock = vi.fn<typeof fetch>(() => {
    throw new TypeError("network down");
  });

  vi.stubGlobal("fetch", fetchMock);

  await createDiscordNotification(t, identity, ["registration.created"]);

  const [notification] = await notificationRows(t, orgId);

  await expect(
    t.mutation(api.registrations.register, {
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
  expect(saved?.lastError).toBe("Could not reach Discord");
  expect(saved?.lastAttemptAt).toBeTruthy();
  expect(saved?.lastSuccessAt).toBeUndefined();
});

test("a 429 waits for Discord's full retry-after", async () => {
  const t = convexTest(schema, modules);
  const { identity, event } = await seedEvent(t);

  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(JSON.stringify({ retry_after: 180 }), {
        status: 429,
        headers: { "retry-after": "180", "content-type": "application/json" },
      }),
    ),
  );

  await createDiscordNotification(t, identity, ["registration.created"]);

  await t.mutation(api.registrations.register, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });

  const before = Date.now();
  await t.finishAllScheduledFunctions(() => {});

  const retries = await t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").collect()).filter(
      (job) => job.state.kind === "pending" && job.name.includes("notifications:deliver"),
    ),
  );

  expect(retries).toHaveLength(1);
  expect(retries[0]?.scheduledTime).toBeGreaterThanOrEqual(before + 179_000);
});

test("a result from a replaced URL does not overwrite the new status", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await seedEvent(t);

  const notificationId = await createDiscordNotification(t, identity);
  const [saved] = await notificationRows(t, orgId);

  if (!saved) throw new Error("Expected a saved Notification");

  await t.withIdentity(identity).mutation(api.notifications.update, {
    notificationId,
    channel: "discord",
    webhookUrl: REPLACEMENT_DISCORD_URL,
    enabledEvents: ["registration.created"],
  });

  await t.mutation(internal.notifications.recordDelivery, {
    notificationId: saved._id,
    fingerprint: notificationFingerprint({ channel: "discord", webhookUrl: DISCORD_URL }),
    success: true,
  });

  const afterStale = await t.run(async (ctx) => await ctx.db.get("notifications", saved._id));
  expect(afterStale?.lastSuccessAt).toBeUndefined();
  expect(afterStale?.lastAttemptAt).toBeUndefined();

  await t.mutation(internal.notifications.recordDelivery, {
    notificationId: saved._id,
    fingerprint: notificationFingerprint({
      channel: "discord",
      webhookUrl: REPLACEMENT_DISCORD_URL,
    }),
    success: true,
  });

  const afterCurrent = await t.run(async (ctx) => await ctx.db.get("notifications", saved._id));
  expect(afterCurrent?.lastSuccessAt).toBeTruthy();
});

test("a Pushover Notification delivers a safe push message", async () => {
  const t = convexTest(schema, modules);
  const { identity, event } = await seedEvent(t);
  const fieldId = await addTextParticipantField(t, event._id);
  const requests = captureRequests();

  await createPushoverNotification(t, identity, ["registration.created"]);
  await t.mutation(api.registrations.register, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: { [fieldId]: "vegan-secret-answer" },
  });

  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const payload: PushoverPayload = JSON.parse(requests[0].body);

  expect(requests[0].url).toBe(PUSHOVER_ENDPOINT);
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
  await t.mutation(api.registrations.register, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });

  await t.finishAllScheduledFunctions(() => {});

  const [notification] = await notificationRows(t, orgId);

  expect(notification?.lastError).toBe("Pushover: user key is invalid");
  expect(notification?.lastError).not.toContain(PUSHOVER_APP_TOKEN);
  expect(notification?.lastError).not.toContain(PUSHOVER_USER_KEY);
});

test("multiple Notifications receive only their enabled kinds", async () => {
  const t = convexTest(schema, modules);
  const { identity, event } = await seedEvent(t);
  const requests = captureRequests();

  await createDiscordNotification(t, identity, ["registration.created"]);
  await createPushoverNotification(t, identity, ["waitlist.joined"]);

  await t.mutation(api.registrations.register, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: {},
  });

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { status: "waitlist" });
  });

  await t.mutation(api.waitlist.join, {
    eventSlug: event.slug,
    name: "Grace Hopper",
    email: "grace@example.com",
  });

  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(2);
  expect(requests.map((request) => request.url)).toEqual([DISCORD_URL, PUSHOVER_ENDPOINT]);

  const discord: DiscordPayload = JSON.parse(requests[0].body);
  const pushover: PushoverPayload = JSON.parse(requests[1].body);

  expect(discord.embeds[0].description).toContain("Ada Lovelace");
  expect(pushover.message).toContain("Grace Hopper");
});

test("removing a Notification stops its deliveries", async () => {
  const t = convexTest(schema, modules);
  const { identity, event } = await seedEvent(t);
  const requests = captureRequests();

  const notificationId = await createDiscordNotification(t, identity);

  await t.withIdentity(identity).mutation(api.notifications.remove, { notificationId });
  await t.mutation(api.registrations.register, {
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
  const { identity } = await seedEvent(t);
  const requests = captureRequests();

  const notificationId = await createPushoverNotification(t, identity);

  await t.withIdentity(identity).action(api.notifications.sendTest, { notificationId });

  expect(requests).toHaveLength(1);
  const payload: PushoverPayload = JSON.parse(requests[0].body);

  expect(requests[0].url).toBe(PUSHOVER_ENDPOINT);
  expect(payload.title).toContain("test notification");
  expect(payload.message).toContain("Pushover is connected to Test Organisation");
});

test("sendTest rejects a caller who is not an admin", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedEvent(t);
  const notificationId = await createDiscordNotification(t, identity);

  await expect(
    t
      .withIdentity({ subject: "someone-else" })
      .action(api.notifications.sendTest, { notificationId }),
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
      updatedAt: Date.now(),
    });
  });
}

test("sendTest rejects a Notification from another Organisation", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedEvent(t);
  const otherNotificationId = await insertNotificationForOtherOrg(t);

  await expect(
    t
      .withIdentity(identity)
      .action(api.notifications.sendTest, { notificationId: otherNotificationId }),
  ).rejects.toThrow("Notification not found");
});

test("a Notification cannot be updated or removed through another Organisation's id", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedEvent(t);
  const otherNotificationId = await insertNotificationForOtherOrg(t);

  await expect(
    t.withIdentity(identity).mutation(api.notifications.update, {
      notificationId: otherNotificationId,
      channel: "discord",
      webhookUrl: DISCORD_URL,
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow("Notification not found");

  await expect(
    t.withIdentity(identity).mutation(api.notifications.remove, {
      notificationId: otherNotificationId,
    }),
  ).rejects.toThrow("Notification not found");
});

test("switching a Notification's channel replaces its connection fields", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await seedEvent(t);

  const notificationId = await createDiscordNotification(t, identity);

  await t.withIdentity(identity).mutation(api.notifications.update, {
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
  const { identity } = await seedEvent(t);

  for (let index = 0; index < 20; index += 1) {
    await createDiscordNotification(t, identity);
  }

  await expect(createDiscordNotification(t, identity)).rejects.toThrow(
    "You can add up to 20 Notifications",
  );
});

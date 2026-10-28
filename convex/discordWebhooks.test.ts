/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  buildDiscordWebhookPayload,
  formatEventDates,
  parseDiscordWebhookUrl,
} from "./lib/discordWebhook";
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

type CapturedPayload = {
  username: string;
  embeds: Array<{
    color: number;
    description: string;
    fields: Array<{ name: string; value: string }>;
  }>;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

async function seedEvent(
  t: ReturnType<typeof convexTest>,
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
      slug: "webhook-event",
      status: options.status ?? "accepting",
      ticketPriceCents: options.ticketPriceCents,
    });

    return { orgId: org._id, identity: { subject: user.subject }, event };
  });
}

/** Adds one optional text Participant Field and returns its id, the answer key. */
async function addTextParticipantField(
  t: ReturnType<typeof convexTest>,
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

/** Stubs fetch, returning 204, and records every request body. */
function captureDiscordRequests(): Array<{ url: string; body: string }> {
  const requests: Array<{ url: string; body: string }> = [];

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

test("reversed Event dates do not stop a notification", () => {
  const start = Date.UTC(2026, 10, 18);
  const end = Date.UTC(2026, 10, 11);

  expect(() => formatEventDates(start, end)).not.toThrow();
  expect(formatEventDates(start, end)).toBe("Wednesday, 18 November 2026");
});

test("long input stays inside Discord's total embed text limit", () => {
  const payload = buildDiscordWebhookPayload(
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

test("an admin can save a webhook in canonical event order", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await seedEvent(t);

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: DISCORD_URL,
    enabledEvents: ["waitlist.joined", "registration.created", "registration.created"],
  });

  const saved = await t.run((ctx) =>
    ctx.db
      .query("discordWebhooks")
      .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
      .unique(),
  );

  expect(saved?.url).toBe(DISCORD_URL);
  expect(saved?.enabledEvents).toEqual(["registration.created", "waitlist.joined"]);

  const read = await t.withIdentity(identity).query(api.discordWebhooks.get, {});
  expect(read?.url).toBe(DISCORD_URL);
});

test("a caller who is not an admin cannot read or update the webhook", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await seedEvent(t);
  const stranger = { subject: "someone-else" };

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: DISCORD_URL,
    enabledEvents: ["registration.created"],
  });

  await expect(t.withIdentity(stranger).query(api.discordWebhooks.get, {})).rejects.toThrow(
    "You do not have access to this organisation",
  );
  await expect(
    t.withIdentity(stranger).mutation(api.discordWebhooks.update, {
      url: DISCORD_URL,
      enabledEvents: [],
    }),
  ).rejects.toThrow("You do not have access to this organisation");

  const saved = await t.run((ctx) =>
    ctx.db
      .query("discordWebhooks")
      .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
      .unique(),
  );

  expect(saved?.enabledEvents).toEqual(["registration.created"]);
});

test("the mutation rejects a URL that is not a Discord webhook", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedEvent(t);

  await expect(
    t.withIdentity(identity).mutation(api.discordWebhooks.update, {
      url: "https://discord.com.evil.test/api/webhooks/123456789012345678/token",
      enabledEvents: ["registration.created"],
    }),
  ).rejects.toThrow("Enter a Discord webhook URL");
});

test("a free registration notifies with only safe fields and the accent colour", async () => {
  const t = convexTest(schema, modules);
  const { identity, event } = await seedEvent(t, { accentColor: "#ff8800" });
  const fieldId = await addTextParticipantField(t, event._id);

  await t.run(async (ctx) => {
    await ctx.db.patch("events", event._id, { contactEmail: "organiser-secret@example.com" });
  });

  const requests = captureDiscordRequests();

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: DISCORD_URL,
    enabledEvents: ["registration.created"],
  });
  await t.mutation(api.registrations.register, {
    eventSlug: event.slug,
    attendeeName: "Ada Lovelace",
    attendeeEmail: "ada@example.com",
    answers: { [fieldId]: "vegan-secret-answer" },
  });

  await t.finishAllScheduledFunctions(() => {});

  expect(requests).toHaveLength(1);
  const [request] = requests;
  const payload: CapturedPayload = JSON.parse(request.body);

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

  // Hard privacy rule: an email address, field answer or ticket token never
  // leaves Lectern.
  const sent = JSON.stringify(payload);
  expect(sent).not.toContain("ada@example.com");
  expect(sent).not.toContain("organiser-secret@example.com");
  expect(sent).not.toContain("vegan-secret-answer");
  expect(sent).not.toContain(ticket?.accessToken ?? "missing-ticket-token");
});

test("a disabled event kind schedules no delivery", async () => {
  const t = convexTest(schema, modules);
  const { identity, event } = await seedEvent(t);
  const requests = captureDiscordRequests();

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: DISCORD_URL,
    enabledEvents: ["waitlist.joined"],
  });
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
  const requests = captureDiscordRequests();

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: DISCORD_URL,
    enabledEvents: ["waitlist.joined"],
  });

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
  const payload: CapturedPayload = JSON.parse(requests[0].body);
  expect(payload.embeds[0].description).toContain("Grace Hopper");
  expect(payload.embeds[0].fields.find((field) => field.name === "Waitlist")?.value).toBe("1");
  expect(JSON.stringify(payload)).not.toContain("grace@example.com");
});

test("a paid checkout completion notifies once", async () => {
  const t = convexTest(schema, modules);
  const { identity, event } = await seedEvent(t, { ticketPriceCents: 2_500 });
  const requests = captureDiscordRequests();
  const stripeSessionId = "cs_test_webhook_paid";

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: DISCORD_URL,
    enabledEvents: ["registration.created"],
  });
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
  const payload: CapturedPayload = JSON.parse(requests[0].body);
  expect(payload.embeds[0].description).toContain("Ana Ngata");
  expect(payload.embeds[0].fields.find((field) => field.name === "Registrations")?.value).toBe("1");
  expect(JSON.stringify(payload)).not.toContain("ana@example.com");
});

test("a fully discounted checkout registers and notifies once", async () => {
  const t = convexTest(schema, modules);
  const { identity, event } = await seedEvent(t, { ticketPriceCents: 2_500 });
  const requests = captureDiscordRequests();

  await t.run(async (ctx) => await insertDiscountCode(ctx, { event, code: "FREE", type: "free" }));
  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: DISCORD_URL,
    enabledEvents: ["registration.created"],
  });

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
  const payload: CapturedPayload = JSON.parse(requests[0].body);
  expect(payload.embeds[0].description).toContain("Bea Tane");
});

test("importing registrations schedules no delivery", async () => {
  const t = convexTest(schema, modules);
  const { identity, event } = await seedEvent(t);
  const requests = captureDiscordRequests();

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: DISCORD_URL,
    enabledEvents: ["registration.created"],
  });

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

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: DISCORD_URL,
    enabledEvents: ["registration.created"],
  });

  await expect(
    t.mutation(api.registrations.register, {
      eventSlug: event.slug,
      attendeeName: "Ada Lovelace",
      attendeeEmail: "ada@example.com",
      answers: {},
    }),
  ).resolves.toBeDefined();

  // The delivery action swallows the failure rather than throwing.
  await t.finishAllScheduledFunctions(() => {});

  const webhook = await t.run(
    async (ctx) =>
      await ctx.db
        .query("discordWebhooks")
        .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
        .first(),
  );

  // An unknown outcome is not retried: Discord may already have the message.
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(webhook?.lastError).toBe("Could not reach Discord");
  expect(webhook?.lastAttemptAt).toBeTruthy();
  expect(webhook?.lastSuccessAt).toBeUndefined();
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

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: DISCORD_URL,
    enabledEvents: ["registration.created"],
  });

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
      (job) => job.state.kind === "pending" && job.name.includes("discordWebhooks:deliver"),
    ),
  );

  expect(retries).toHaveLength(1);
  expect(retries[0]?.scheduledTime).toBeGreaterThanOrEqual(before + 179_000);
});

test("a result from a replaced URL does not overwrite the new status", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await seedEvent(t);
  const replacementUrl = DISCORD_URL.replace("123456789012345678", "987654321098765432");

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: DISCORD_URL,
    enabledEvents: ["registration.created"],
  });

  const saved = await t.run(
    async (ctx) =>
      await ctx.db
        .query("discordWebhooks")
        .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
        .first(),
  );

  if (!saved) throw new Error("Expected a saved Discord webhook");

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: replacementUrl,
    enabledEvents: ["registration.created"],
  });

  await t.mutation(internal.discordWebhooks.recordDelivery, {
    webhookId: saved._id,
    url: DISCORD_URL,
    success: true,
  });

  const afterStale = await t.run(async (ctx) => await ctx.db.get("discordWebhooks", saved._id));
  expect(afterStale?.lastSuccessAt).toBeUndefined();
  expect(afterStale?.lastAttemptAt).toBeUndefined();

  await t.mutation(internal.discordWebhooks.recordDelivery, {
    webhookId: saved._id,
    url: replacementUrl,
    success: true,
  });

  const afterCurrent = await t.run(async (ctx) => await ctx.db.get("discordWebhooks", saved._id));
  expect(afterCurrent?.lastSuccessAt).toBeTruthy();
});

test("saving an empty URL deletes the webhook", async () => {
  const t = convexTest(schema, modules);
  const { orgId, identity } = await seedEvent(t);

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: DISCORD_URL,
    enabledEvents: ["registration.created"],
  });

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: "   ",
    enabledEvents: ["registration.created"],
  });

  const rows = await t.run(
    async (ctx) =>
      await ctx.db
        .query("discordWebhooks")
        .withIndex("by_orgId", (q) => q.eq("orgId", orgId))
        .collect(),
  );

  expect(rows).toHaveLength(0);
});

test("sendTest rejects a caller who is not an admin", async () => {
  const t = convexTest(schema, modules);
  const { identity } = await seedEvent(t);

  await t.withIdentity(identity).mutation(api.discordWebhooks.update, {
    url: DISCORD_URL,
    enabledEvents: ["registration.created"],
  });

  await expect(
    t.withIdentity({ subject: "someone-else" }).action(api.discordWebhooks.sendTest, {}),
  ).rejects.toThrow("You do not have access to this organisation");
});

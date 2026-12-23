/// <reference types="vite/client" />
import { createHmac, createPublicKey } from "node:crypto";
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { register as registerResend } from "@convex-dev/resend/test";
import type { EmailEvent } from "@convex-dev/resend";
import { Effect, Result } from "effect";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { components, internal } from "@/convex/_generated/api";
import { createAuthConfig } from "@/convex/auth.config";
import { JWKS_CACHE_CONTROL, JWKS_PATH, JWKS_RATE_LIMITED_MESSAGE } from "@/convex/lib/jwks";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { handleResendEventWebhook, sendEmail, sendEmailWithAttachments } from "@/convex/lib/resend";
import { EmailConfigError, ResendWebhookVerificationError } from "@/convex/lib/resendErrors";
import schema from "@/convex/schema";
import { insertOrganization } from "@/convex/test/huiaFixtures";
import { registerBetterAuth } from "@/convex/test/betterAuth";
import { captureLogLines, loggedLines } from "@/convex/lib/log.testHelper";
import { clientIpHeaderName } from "@/shared/auth";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const authModules = import.meta.glob("./betterAuth/**/*.ts");

const SECRET = "test-secret-test-secret-test-secret-1";

const customJwtProviderSchema = z.object({
  type: z.literal("customJwt"),
  jwks: z.string(),
});

const publicJwksSchema = z.object({
  keys: z
    .array(z.looseObject({ kid: z.string(), kty: z.string(), alg: z.string().optional() }))
    .min(1),
});

beforeEach(() => {
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("CONVEX_SITE_URL", "http://127.0.0.1:3211");
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  vi.stubEnv("AUTH_PROXY_SECRET", SECRET);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function setUp() {
  const t = convexTest(schema, modules);

  registerRateLimiter(t);
  registerBetterAuth(t, authModules);
  registerResend(t);

  return t;
}

/** Fetches the key set once so a signing key is stored. Without one, every concurrent request the limit lets through generates its own RSA key, which can use up a test's timeout. */
async function storeSigningKey(t: ReturnType<typeof setUp>) {
  await t.fetch(JWKS_PATH, { method: "GET" });
}

const RESEND_WEBHOOK_RAW_KEY = Buffer.from("resend-webhook-test-signing-key!");
const RESEND_WEBHOOK_SECRET = `whsec_${RESEND_WEBHOOK_RAW_KEY.toString("base64")}`;

function signedResendWebhookHeaders(body: string, msgId = "msg_1") {
  const timestamp = String(Math.floor(Date.now() / 1000));

  const signature = createHmac("sha256", RESEND_WEBHOOK_RAW_KEY)
    .update(`${msgId}.${timestamp}.${body}`)
    .digest("base64");

  return {
    "content-type": "application/json",
    "svix-id": msgId,
    "svix-timestamp": timestamp,
    "svix-signature": `v1,${signature}`,
  };
}

test("the JWKS key set is routed on its own so Better Auth never rate limits it", async () => {
  const router = (await import("@/convex/http")).default;

  expect(router.lookup("/api/auth/convex/jwks", "GET")?.[2]).toBe("/api/auth/convex/jwks");
  expect(router.lookup("/api/auth/sign-in/email", "GET")?.[2]).toBe("/api/auth/*");
});

test("the key set is served with a public cache lifetime", async () => {
  const t = setUp();
  const first = await t.fetch(JWKS_PATH, { method: "GET" });
  const firstBody = await first.text();

  expect(first.status).toBe(200);
  expect(first.headers.get("cache-control")).toBe(JWKS_CACHE_CONTROL);
  expect(JSON.parse(firstBody).keys.length).toBeGreaterThan(0);

  const second = await t.fetch(JWKS_PATH, { method: "GET" });

  expect(second.status).toBe(200);
  expect(await second.text()).toBe(firstBody);
});

test("a fetch a second serves keys as usual", async () => {
  const t = setUp();

  for (let request = 0; request < 30; request += 1) {
    vi.advanceTimersByTime(1000);

    const response = await t.fetch(JWKS_PATH, { method: "GET" });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(JWKS_CACHE_CONTROL);
  }
});

test("when the rate limiter fails, the key set is still served and the failure is logged by tag", async () => {
  const t = convexTest(schema, modules);
  const logged = vi.spyOn(console, "warn").mockImplementation(() => {});

  registerBetterAuth(t, authModules);

  const response = await t.fetch(JWKS_PATH, { method: "GET" });

  expect(response.status).toBe(200);
  publicJwksSchema.parse(await response.json());
  expect(loggedLines(logged)).toContainEqual(
    expect.objectContaining({
      message: "The shared JWKS rate limit could not be applied, so the key set was served",
      errorTag: "JwksRateLimitError",
      operation: "limitJwksRequest",
      reason: "RateLimiterFailed",
    }),
  );
});

test("a burst past the ceiling is refused with a retry-after instead of empty keys", async () => {
  const t = setUp();

  await storeSigningKey(t);

  const responses = await Promise.all(
    Array.from({ length: 400 }, async () => await t.fetch(JWKS_PATH, { method: "GET" })),
  );

  const statuses = responses.map((response) => response.status);
  const refused = responses.find((response) => response.status === 429);

  expect(statuses.every((status) => status === 200 || status === 429)).toBe(true);
  expect(statuses.filter((status) => status === 429).length).toBeGreaterThan(0);
  expect(refused).toBeDefined();
  expect(refused?.headers.get("cache-control")).toBe("no-store");
  expect(Number(refused?.headers.get("retry-after"))).toBeGreaterThan(0);
  expect(await refused?.json()).toEqual({ message: JWKS_RATE_LIMITED_MESSAGE });
});

test("with static JWKS set, the verifier gets an embedded public key set even while the JWKS route is rate-limited", async () => {
  const t = setUp();
  const latest = await t.action(internal.authKeys.getLatestJwks, {});

  vi.stubEnv("JWKS", JSON.stringify(latest));

  const routeResponse = await t.fetch(JWKS_PATH, { method: "GET" });

  expect(routeResponse.status).toBe(200);

  const routeKeys = publicJwksSchema.parse(await routeResponse.json());

  const responses = await Promise.all(
    Array.from({ length: 400 }, async () => await t.fetch(JWKS_PATH, { method: "GET" })),
  );

  expect(responses.some((response) => response.status === 429)).toBe(true);

  const provider = customJwtProviderSchema.parse(createAuthConfig().providers[0]);

  expect(provider.jwks.startsWith("data:text/plain;charset=utf-8;base64,")).toBe(true);

  const encoded = provider.jwks.slice("data:text/plain;charset=utf-8;base64,".length);

  const embeddedKeys = publicJwksSchema.parse(
    JSON.parse(Buffer.from(encoded, "base64").toString("utf8")),
  );

  expect(embeddedKeys.keys[0]?.kid).toBe(routeKeys.keys[0]?.kid);
  expect(createPublicKey({ key: embeddedKeys.keys[0] ?? {}, format: "jwk" }).type).toBe("public");

  const rotated = await t.action(internal.authKeys.rotateKeys, {});

  expect(rotated[0]?.id).toBeDefined();
  expect(rotated[0]?.id).not.toBe(latest[0]?.id);
});

test("every /64 inside one IPv6 /48 shares one sign-in rate-limit bucket", async () => {
  const t = setUp();
  const ipHeader = clientIpHeaderName(SECRET);

  async function attemptSignIn(ip: string) {
    return await t.fetch("/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "content-type": "application/json",
        [ipHeader]: ip,
      },
      body: JSON.stringify({ email: "nobody@example.com", password: "wrong-password-123" }),
    });
  }

  for (const ip of ["2001:db8:42:1::1", "2001:db8:42:2::1", "2001:db8:42:3::1"]) {
    const response = await attemptSignIn(ip);

    expect(response.status).toBe(401);
  }

  const samePrefix = await attemptSignIn("2001:db8:42:ff00::9");

  expect(samePrefix.status).toBe(429);

  const otherPrefix = await attemptSignIn("2001:db8:43:1::1");

  expect(otherPrefix.status).toBe(401);
});

test("POST /webhooks/resend returns 500 without leaking detail when RESEND_WEBHOOK_SECRET is missing or invalid", async () => {
  const t = setUp();
  const logs = captureLogLines();

  vi.stubEnv("RESEND_WEBHOOK_SECRET", "");

  const missingResponse = await t.fetch("/webhooks/resend", {
    method: "POST",
    body: "{}",
  });

  expect(missingResponse.status).toBe(500);
  expect(await missingResponse.text()).toBe("");
  expect(logs()).toEqual([
    {
      level: "error",
      message: "Resend webhook is not configured",
      operation: "handleResendEventWebhook",
      reason: "WebhookSecretMissing",
    },
  ]);

  await t.run(async (ctx) => {
    const missingResult = await handleResendEventWebhook(
      ctx,
      new Request("https://example.test/webhooks/resend", { method: "POST", body: "{}" }),
    );

    const missingError = Result.isFailure(missingResult) ? missingResult.failure : null;

    expect(missingError).toBeInstanceOf(EmailConfigError);
    expect(missingError).toMatchObject({
      operation: "handleResendEventWebhook",
      reason: "WebhookSecretMissing",
    });
  });

  vi.stubEnv("RESEND_WEBHOOK_SECRET", "whsec_not-valid-base64!!!");

  const invalidSecretResponse = await t.fetch("/webhooks/resend", {
    method: "POST",
    body: "{}",
  });

  expect(invalidSecretResponse.status).toBe(500);
  expect(await invalidSecretResponse.text()).toBe("");

  await t.run(async (ctx) => {
    const invalidSecretResult = await handleResendEventWebhook(
      ctx,
      new Request("https://example.test/webhooks/resend", { method: "POST", body: "{}" }),
    );

    const invalidSecretError = Result.isFailure(invalidSecretResult)
      ? invalidSecretResult.failure
      : null;

    expect(invalidSecretError).toBeInstanceOf(EmailConfigError);
    expect(invalidSecretError).toMatchObject({
      operation: "handleResendEventWebhook",
      reason: "WebhookSecretInvalid",
    });
  });
});

function rejectedDelivery(reason: string) {
  return {
    level: "warn",
    message: expect.stringContaining("RESEND_WEBHOOK_SECRET"),
    reason,
  };
}

test("POST /webhooks/resend returns 400 on bad Svix signatures and malformed JSON, and 200 on valid signed events", async () => {
  vi.stubEnv("RESEND_WEBHOOK_SECRET", RESEND_WEBHOOK_SECRET);
  const t = setUp();
  const logs = captureLogLines();

  const unsignedResponse = await t.fetch("/webhooks/resend", {
    method: "POST",
    body: JSON.stringify({ type: "email.sent" }),
  });

  expect(unsignedResponse.status).toBe(400);
  expect(await unsignedResponse.text()).toBe("");
  expect(logs()).toEqual([rejectedDelivery("InvalidSignature")]);

  await t.run(async (ctx) => {
    const badSignatureResult = await handleResendEventWebhook(
      ctx,
      new Request("https://example.test/webhooks/resend", {
        method: "POST",
        headers: {
          "svix-id": "msg_bad",
          "svix-timestamp": String(Math.floor(Date.now() / 1000)),
          "svix-signature": "v1,invalid",
        },
        body: JSON.stringify({ type: "email.sent" }),
      }),
    );

    const badSignatureError = Result.isFailure(badSignatureResult)
      ? badSignatureResult.failure
      : null;

    expect(badSignatureError).toBeInstanceOf(ResendWebhookVerificationError);
    expect(badSignatureError).toMatchObject({
      operation: "handleResendEventWebhook",
      reason: "InvalidSignature",
    });
  });

  const invalidJsonBody = "{not-json";
  const invalidJsonHeaders = signedResendWebhookHeaders(invalidJsonBody, "msg_bad_json");

  const invalidJsonResponse = await t.fetch("/webhooks/resend", {
    method: "POST",
    headers: invalidJsonHeaders,
    body: invalidJsonBody,
  });

  expect(invalidJsonResponse.status).toBe(400);
  expect(await invalidJsonResponse.text()).toBe("");
  expect(logs()).toEqual([
    rejectedDelivery("InvalidSignature"),
    rejectedDelivery("InvalidPayload"),
  ]);

  await t.run(async (ctx) => {
    const invalidJsonResult = await handleResendEventWebhook(
      ctx,
      new Request("https://example.test/webhooks/resend", {
        method: "POST",
        headers: invalidJsonHeaders,
        body: invalidJsonBody,
      }),
    );

    const invalidJsonError = Result.isFailure(invalidJsonResult) ? invalidJsonResult.failure : null;

    expect(invalidJsonError).toBeInstanceOf(ResendWebhookVerificationError);
    expect(invalidJsonError).toMatchObject({
      operation: "handleResendEventWebhook",
      reason: "InvalidPayload",
    });
  });

  const emailId = await t.mutation(components.resend.lib.createManualEmail, {
    from: "tickets@events.local",
    to: "ana@example.com",
    subject: "Ticket",
  });

  await t.mutation(components.resend.lib.updateManualEmail, {
    emailId,
    status: "sent",
    resendId: "re_webhook_ok",
  });

  const validBody = JSON.stringify({
    type: "email.delivered",
    created_at: new Date().toISOString(),
    data: {
      created_at: new Date().toISOString(),
      email_id: "re_webhook_ok",
      from: "tickets@events.local",
      to: ["ana@example.com"],
      subject: "Ticket",
    },
  });

  const validResponse = await t.fetch("/webhooks/resend", {
    method: "POST",
    headers: signedResendWebhookHeaders(validBody, "msg_valid"),
    body: validBody,
  });

  expect(validResponse.status).toBe(200);
});

test("POST /webhooks/resend treats a prefix-only RESEND_WEBHOOK_SECRET as a configuration failure, not a bad signature", async () => {
  vi.stubEnv("RESEND_WEBHOOK_SECRET", "whsec_");
  const t = setUp();
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const body = JSON.stringify({ type: "email.sent" });

  const response = await t.fetch("/webhooks/resend", {
    method: "POST",
    headers: signedResendWebhookHeaders(body, "msg_genuine"),
    body,
  });

  expect(response.status).toBe(500);
  expect(await response.text()).toBe("");
  expect(loggedLines(logged)).toContainEqual({
    level: "error",
    message: "Resend webhook is not configured",
    operation: "handleResendEventWebhook",
    reason: "WebhookSecretInvalid",
  });
});

test("handleResendEventWebhook propagates unexpected component defects instead of swallowing them", async () => {
  vi.stubEnv("RESEND_WEBHOOK_SECRET", RESEND_WEBHOOK_SECRET);
  const t = convexTest(schema, modules);

  const validBody = JSON.stringify({
    type: "email.delivered",
    created_at: new Date().toISOString(),
    data: {
      created_at: new Date().toISOString(),
      email_id: "re_missing_component",
      from: "tickets@events.local",
      to: ["ana@example.com"],
      subject: "Ticket",
    },
  });

  await expect(
    t.run(
      async (ctx) =>
        await handleResendEventWebhook(
          ctx,
          new Request("https://example.test/webhooks/resend", {
            method: "POST",
            headers: signedResendWebhookHeaders(validBody, "msg_defect"),
            body: validBody,
          }),
        ),
    ),
  ).rejects.toThrow("resend");
});

const ATTACHMENT_EMAIL_RESEND_ID = "re_attachment";

/** Sends an email with an attachment, which the Resend component records without queueing. */
async function sendAttachmentEmail(t: ReturnType<typeof setUp>) {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("RESEND_WEBHOOK_SECRET", RESEND_WEBHOOK_SECRET);
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ id: ATTACHMENT_EMAIL_RESEND_ID })));

  const notificationId = await insertEmailNotification(t);

  await t.action(async (ctx) => {
    const sent = await runConvexAction(
      sendEmailWithAttachments(
        ctx,
        {
          to: "ana@example.com",
          replyTo: null,
          subject: "Ticket",
          html: "<p>Ticket</p>",
          seed: { purpose: "notification-test", notificationId, testId: "attachment" },
        },
        [{ filename: "event.ics", contentType: "text/calendar", text: "BEGIN:VCALENDAR" }],
      ).pipe(Effect.result),
      (error: never) => error,
    );

    expect(sent).toMatchObject(Result.succeed({ handoff: "sent" }));
  });
}

async function insertEmailNotification(t: ReturnType<typeof setUp>) {
  return await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);

    return await ctx.db.insert("notifications", {
      orgId: organization._id,
      enabledEvents: [],
      connection: { channel: "email", address: "ana@example.com" },
      verification: { kind: "none" },
      updatedAt: Date.now(),
    });
  });
}

function attachmentEmailEventData() {
  const timestamp = new Date().toISOString();

  return {
    created_at: timestamp,
    email_id: ATTACHMENT_EMAIL_RESEND_ID,
    from: "tickets@events.local",
    to: ["ana@example.com"],
    subject: "Ticket",
  };
}

function failedEvent(): EmailEvent {
  return {
    type: "email.failed",
    created_at: new Date().toISOString(),
    data: { ...attachmentEmailEventData(), failed: { reason: "Domain not verified" } },
  };
}

async function deliverResendEvent(t: ReturnType<typeof setUp>, event: EmailEvent) {
  const body = JSON.stringify(event);

  const response = await t.fetch("/webhooks/resend", {
    method: "POST",
    headers: signedResendWebhookHeaders(body),
    body,
  });

  expect(response.status).toBe(200);

  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

function sendFailures(logs: ReturnType<typeof captureLogLines>) {
  return logs().filter((line) => line["reason"] === "Domain not verified");
}

test("a bounce suppresses the address on a deployment that has never queued an email", async () => {
  const t = setUp();

  await sendAttachmentEmail(t);
  await deliverResendEvent(t, {
    type: "email.bounced",
    created_at: new Date().toISOString(),
    data: {
      ...attachmentEmailEventData(),
      bounce: { type: "Permanent", subType: "General", message: "Mailbox does not exist" },
    },
  });

  expect(await t.run(async (ctx) => await ctx.db.query("emailSuppressions").take(5))).toMatchObject(
    [{ address: "ana@example.com", reason: "hard_bounce" }],
  );
});

test("a failed email is logged once when its webhook is delivered twice, on a deployment that has never queued an email", async () => {
  const t = setUp();
  const logs = captureLogLines();
  const event = failedEvent();

  await sendAttachmentEmail(t);
  await deliverResendEvent(t, event);
  await deliverResendEvent(t, event);

  expect(sendFailures(logs)).toHaveLength(1);
});

test("a failed email is logged once when its webhook is delivered twice, on a deployment that has queued an email", async () => {
  const t = setUp();
  const logs = captureLogLines();
  const event = failedEvent();

  await sendAttachmentEmail(t);

  const notificationId = await insertEmailNotification(t);

  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ data: [{ id: "re_queued" }] })));

  await t.run(async (ctx) => {
    const queued = await sendEmail(ctx, {
      to: "ben@example.com",
      replyTo: null,
      subject: "Code",
      html: "<p>Code</p>",
      seed: { purpose: "notification-test", notificationId, testId: "queued" },
    });

    expect(Result.isSuccess(queued)).toBe(true);
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  await deliverResendEvent(t, event);
  await deliverResendEvent(t, event);

  expect(sendFailures(logs)).toHaveLength(1);
});

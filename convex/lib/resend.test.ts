/// <reference types="vite/client" />
import { createServer } from "node:http";
import { register as registerResend } from "@convex-dev/resend/test";
import { Result } from "effect";
import { convexTest } from "convex-test";
import { z } from "zod";
import { afterEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { components } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { ActionCtx, MutationCtx } from "@/convex/_generated/server";
import {
  EmailConfigError,
  ResendProviderRejectedError,
  ResendProviderUnavailableError,
  sendEmail,
  sendEmailWithAttachments,
} from "@/convex/lib/resend";
import type { OutgoingEmail } from "@/convex/lib/resend";
import schema from "@/convex/schema";
import { insertOrganization } from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const SAMPLE_ATTACHMENT = {
  filename: "event.ics",
  contentType: "text/calendar; charset=utf-8",
  text: "BEGIN:VCALENDAR\r\nEND:VCALENDAR",
};

const manualEmailUpdateArgs = z.object({ emailId: z.string(), status: z.string() });

function sampleOutgoingEmail(notificationId: Id<"notifications">, testId: string): OutgoingEmail {
  return {
    to: "ana@example.com",
    replyTo: null,
    subject: "Hello",
    html: "<p>Hello</p>",
    seed: { purpose: "notification-test", notificationId, testId },
  };
}

async function runWithRetryTimers<T>(task: Promise<T>): Promise<T> {
  const progress = { settled: false };

  const markSettled = () => {
    progress.settled = true;
  };

  void task.then(markSettled, markSettled);

  while (!progress.settled) await vi.advanceTimersByTimeAsync(500);

  return await task;
}

async function seedNotificationId(ctx: MutationCtx): Promise<Id<"notifications">> {
  const org = await insertOrganization(ctx);

  return await ctx.db.insert("notifications", {
    orgId: org._id,
    enabledEvents: ["registration.created"],
    connection: { channel: "email", address: "ana@example.com" },
    verification: { kind: "verified", verifiedAt: Date.now() },
    updatedAt: Date.now(),
  });
}

test("sendEmail returns EmailConfigError when no email transport is configured", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "");

  const t = convexTest(schema, modules);

  await t.run(async (ctx) => {
    const notificationId = await seedNotificationId(ctx);

    const result = await sendEmail(ctx, {
      to: "ana@example.com",
      replyTo: null,
      subject: "Hello",
      html: "<p>Hello</p>",
      seed: { purpose: "notification-test", notificationId, testId: "t_1" },
    });

    const failure = Result.isFailure(result) ? result.failure : null;

    expect(failure).toBeInstanceOf(EmailConfigError);
    expect(failure).toMatchObject({
      operation: "prepareEmail",
      reason: "TransportNotConfigured",
    });
  });
});

test("sendEmail queues via Resend when configured and propagates unexpected component defects", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");

  const configured = convexTest(schema, modules);
  registerResend(configured);

  await configured.run(async (ctx) => {
    const notificationId = await seedNotificationId(ctx);

    const result = await sendEmail(ctx, {
      to: "ana@example.com",
      replyTo: null,
      subject: "Hello",
      html: "<p>Hello</p>",
      seed: { purpose: "notification-test", notificationId, testId: "t_2" },
    });

    const sent = Result.isSuccess(result) ? result.success : null;

    expect(sent).toMatchObject({ resendEmailId: expect.any(String) });
  });

  const broken = convexTest(schema, modules);

  await expect(
    broken.run(async (ctx) => {
      const notificationId = await seedNotificationId(ctx);

      await sendEmail(ctx, {
        to: "ana@example.com",
        replyTo: null,
        subject: "Hello",
        html: "<p>Hello</p>",
        seed: { purpose: "notification-test", notificationId, testId: "t_3" },
      });
    }),
  ).rejects.toThrow("resend");
});

test("sendEmailWithAttachments returns EmailConfigError when no email transport is configured", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "");

  const t = convexTest(schema, modules);
  const notificationId = await t.run(async (ctx) => await seedNotificationId(ctx));

  await t.action(async (ctx) => {
    const withoutAttachments = await sendEmailWithAttachments(
      ctx,
      sampleOutgoingEmail(notificationId, "att_unconfigured_1"),
      [],
    );

    const withoutAttachmentsError = Result.isFailure(withoutAttachments)
      ? withoutAttachments.failure
      : null;

    expect(withoutAttachmentsError).toBeInstanceOf(EmailConfigError);
    expect(withoutAttachmentsError).toMatchObject({
      operation: "prepareEmail",
      reason: "TransportNotConfigured",
    });

    const withAttachments = await sendEmailWithAttachments(
      ctx,
      sampleOutgoingEmail(notificationId, "att_unconfigured_2"),
      [SAMPLE_ATTACHMENT],
    );

    const withAttachmentsError = Result.isFailure(withAttachments) ? withAttachments.failure : null;

    expect(withAttachmentsError).toBeInstanceOf(EmailConfigError);
    expect(withAttachmentsError).toMatchObject({
      operation: "prepareEmail",
      reason: "TransportNotConfigured",
    });
  });
});

test("sendEmailWithAttachments returns ResendProviderRejectedError without retrying on 4xx and records failed status", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");

  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response("invalid recipient", { status: 422 }));

  vi.stubGlobal("fetch", fetchMock);

  const t = convexTest(schema, modules);
  registerResend(t);
  const notificationId = await t.run(async (ctx) => await seedNotificationId(ctx));

  await t.action(async (ctx) => {
    const result = await sendEmailWithAttachments(
      ctx,
      sampleOutgoingEmail(notificationId, "att_422"),
      [SAMPLE_ATTACHMENT],
    );

    const failure = Result.isFailure(result) ? result.failure : null;

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(failure).toBeInstanceOf(ResendProviderRejectedError);
    expect(failure).toMatchObject({
      operation: "postEmailToResend",
      reason: "Rejected",
      status: 422,
      cause: "invalid recipient",
    });
  });

  const claims = await t.run(async (ctx) => await ctx.db.query("manualEmails").take(5));

  expect(claims).toHaveLength(1);
  await expect(
    t.query(components.resend.lib.get, { emailId: claims[0]?.resendEmailId ?? "" }),
  ).resolves.toMatchObject({ status: "failed" });
});

test("sendEmailWithAttachments returns ResendProviderUnavailableError after exhausting network and retryable HTTP errors", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.useFakeTimers();

  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);

  const t = convexTest(schema, modules);
  registerResend(t);
  const notificationId = await t.run(async (ctx) => await seedNotificationId(ctx));

  fetchMock.mockRejectedValue(new TypeError("fetch failed"));

  await runWithRetryTimers(
    t.action(async (ctx) => {
      const networkResult = await sendEmailWithAttachments(
        ctx,
        sampleOutgoingEmail(notificationId, "att_net"),
        [SAMPLE_ATTACHMENT],
      );

      const networkError = Result.isFailure(networkResult) ? networkResult.failure : null;

      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(networkError).toBeInstanceOf(ResendProviderUnavailableError);
      expect(networkError).toMatchObject({
        operation: "postEmailToResend",
        reason: "NetworkError",
      });
    }),
  );

  fetchMock.mockReset();
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response("rate limited", { status: 429 })),
  );

  await runWithRetryTimers(
    t.action(async (ctx) => {
      const rateLimitedResult = await sendEmailWithAttachments(
        ctx,
        sampleOutgoingEmail(notificationId, "att_429"),
        [SAMPLE_ATTACHMENT],
      );

      const rateLimitedError = Result.isFailure(rateLimitedResult)
        ? rateLimitedResult.failure
        : null;

      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(rateLimitedError).toBeInstanceOf(ResendProviderUnavailableError);
      expect(rateLimitedError).toMatchObject({
        operation: "postEmailToResend",
        reason: "RateLimited",
        status: 429,
      });
    }),
  );

  fetchMock.mockReset();
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response("service unavailable", { status: 503 })),
  );

  await runWithRetryTimers(
    t.action(async (ctx) => {
      const serverResult = await sendEmailWithAttachments(
        ctx,
        sampleOutgoingEmail(notificationId, "att_503"),
        [SAMPLE_ATTACHMENT],
      );

      const serverError = Result.isFailure(serverResult) ? serverResult.failure : null;

      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(serverError).toBeInstanceOf(ResendProviderUnavailableError);
      expect(serverError).toMatchObject({
        operation: "postEmailToResend",
        reason: "ServerError",
        status: 503,
      });
    }),
  );
});

test("sendEmailWithAttachments propagates updateManualEmail defects without marking the sent email failed", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");

  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ id: "re_ok" }));
  vi.stubGlobal("fetch", fetchMock);

  const t = convexTest(schema, modules);
  registerResend(t);
  const notificationId = await t.run(async (ctx) => await seedNotificationId(ctx));

  const updateStatuses: string[] = [];

  await t.action(async (ctx) => {
    const runMutation: ActionCtx["runMutation"] = async (mutationRef, ...rest) => {
      const parsed = manualEmailUpdateArgs.safeParse(rest[0]);

      if (parsed.success) {
        updateStatuses.push(parsed.data.status);

        if (parsed.data.status === "sent") {
          throw new Error("updateManualEmail exploded");
        }
      }

      return await ctx.runMutation(mutationRef, ...rest);
    };

    const actionCtx: ActionCtx = { ...ctx, runMutation };

    await expect(
      sendEmailWithAttachments(actionCtx, sampleOutgoingEmail(notificationId, "att_defect"), [
        SAMPLE_ATTACHMENT,
      ]),
    ).rejects.toThrow("updateManualEmail exploded");
  });

  expect(updateStatuses).toEqual(["sent"]);
});

test("sendEmailWithAttachments treats a 2xx with an unreadable or unparseable body as sent, without retrying", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");

  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  const warned = vi.spyOn(console, "warn").mockImplementation(() => {});

  const t = convexTest(schema, modules);
  registerResend(t);
  const notificationId = await t.run(async (ctx) => await seedNotificationId(ctx));

  const unreadableBody = new ReadableStream({
    start(controller) {
      controller.error(new TypeError("body stream failed"));
    },
  });

  fetchMock
    .mockResolvedValueOnce(new Response("{not-json", { status: 200 }))
    .mockResolvedValueOnce(Response.json({ unexpected: true }))
    .mockResolvedValueOnce(new Response(unreadableBody, { status: 200 }));

  await t.action(async (ctx) => {
    for (const testId of ["att_accepted_bad_json", "att_accepted_payload", "att_accepted_read"]) {
      const result = await sendEmailWithAttachments(
        ctx,
        sampleOutgoingEmail(notificationId, testId),
        [SAMPLE_ATTACHMENT],
      );

      expect(Result.isSuccess(result) ? result.success : result.failure).toMatchObject({
        handoff: "sent",
      });
    }
  });

  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(warned).toHaveBeenCalledTimes(3);

  for (const reason of ["InvalidJson", "UnexpectedPayload", "UnreadableBody"]) {
    expect(warned).toHaveBeenCalledWith(
      "Resend accepted the email but its response could not be read",
      expect.objectContaining({ operation: "postEmailToResend", reason, status: 200 }),
    );
  }

  const claims = await t.run(async (ctx) => await ctx.db.query("manualEmails").take(5));

  expect(claims).toHaveLength(3);

  for (const claim of claims) {
    await expect(
      t.query(components.resend.lib.get, { emailId: claim.resendEmailId }),
    ).resolves.toMatchObject({ status: "sent" });
  }
});

test("sendEmailWithAttachments retries a stalled 409 body and records a stalled 202 body as sent", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");

  let requests = 0;

  const server = createServer((_request, response) => {
    requests++;
    response.writeHead(requests === 1 ? 409 : 202, { "retry-after": "0.001" });
    response.write("{");
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  onTestFinished(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  });

  const { port } = z.object({ port: z.number() }).parse(server.address());
  const fetchFromFixture = fetch;
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (url === "https://api.resend.com/emails/batch") {
      return Promise.resolve(Response.json({ data: [{ id: "re_queued_fixture" }] }));
    }

    return fetchFromFixture(`http://127.0.0.1:${port}`, init);
  });

  const t = convexTest(schema, modules);
  registerResend(t);
  const notificationId = await t.run(seedNotificationId);

  const result = await t.action((ctx) =>
    sendEmailWithAttachments(ctx, sampleOutgoingEmail(notificationId, "att_stalled"), [
      SAMPLE_ATTACHMENT,
    ]),
  );

  expect(result).toMatchObject(Result.succeed({ handoff: "sent" }));
  expect(requests).toBe(2);

  const claims = await t.run(async (ctx) => await ctx.db.query("manualEmails").take(5));
  expect(claims).toHaveLength(1);

  const email = await t.query(components.resend.lib.get, {
    emailId: claims[0]?.resendEmailId ?? "",
  });

  expect(email).toMatchObject({ status: "sent" });
  expect(email?.resendId).toBeUndefined();
});

test("sendEmailWithAttachments rejects a 409 invalid_idempotent_request without retrying", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.useFakeTimers();

  const fetchMock = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      Response.json(
        {
          statusCode: 409,
          name: "invalid_idempotent_request",
          message: "This idempotency key has been used with a different request body.",
        },
        { status: 409 },
      ),
    ),
  );

  vi.stubGlobal("fetch", fetchMock);

  const t = convexTest(schema, modules);
  registerResend(t);
  const notificationId = await t.run(async (ctx) => await seedNotificationId(ctx));

  await runWithRetryTimers(
    t.action(async (ctx) => {
      const result = await sendEmailWithAttachments(
        ctx,
        sampleOutgoingEmail(notificationId, "att_409_invalid"),
        [SAMPLE_ATTACHMENT],
      );

      const failure = Result.isFailure(result) ? result.failure : null;

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(failure).toBeInstanceOf(ResendProviderRejectedError);
      expect(failure).toMatchObject({
        operation: "postEmailToResend",
        reason: "Rejected",
        status: 409,
      });
    }),
  );
});

test("sendEmailWithAttachments retries a 409 concurrent_idempotent_requests as unavailable", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.useFakeTimers();

  const fetchMock = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      Response.json(
        {
          statusCode: 409,
          name: "concurrent_idempotent_requests",
          message: "There is another request in progress with the same idempotency key.",
        },
        { status: 409 },
      ),
    ),
  );

  vi.stubGlobal("fetch", fetchMock);

  const t = convexTest(schema, modules);
  registerResend(t);
  const notificationId = await t.run(async (ctx) => await seedNotificationId(ctx));

  await runWithRetryTimers(
    t.action(async (ctx) => {
      const result = await sendEmailWithAttachments(
        ctx,
        sampleOutgoingEmail(notificationId, "att_409_concurrent"),
        [SAMPLE_ATTACHMENT],
      );

      const failure = Result.isFailure(result) ? result.failure : null;

      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(failure).toBeInstanceOf(ResendProviderUnavailableError);
      expect(failure).toMatchObject({
        operation: "postEmailToResend",
        reason: "Conflict",
        status: 409,
      });
    }),
  );
});

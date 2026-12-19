/// <reference types="vite/client" />
import { register as registerResend } from "@convex-dev/resend/test";
import { Result } from "effect";
import { convexTest } from "convex-test";
import { z } from "zod";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { components } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { ActionCtx, MutationCtx } from "@/convex/_generated/server";
import {
  EmailConfigError,
  ResendProviderRejectedError,
  ResendProviderUnavailableError,
  sendEmail,
  sendEmailWithAttachments,
  type OutgoingEmail,
} from "@/convex/lib/resend";
import schema from "@/convex/schema";
import { insertOrganization } from "@/convex/test/huiaFixtures";
import { JsonParseError } from "@/shared/json";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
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

test("sendEmailWithAttachments returns InvalidResponse without retrying when Resend returns malformed JSON or an unexpected payload", async () => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");

  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);

  const t = convexTest(schema, modules);
  registerResend(t);
  const notificationId = await t.run(async (ctx) => await seedNotificationId(ctx));

  await t.action(async (ctx) => {
    fetchMock.mockResolvedValueOnce(new Response("{not-json", { status: 200 }));

    const badJsonResult = await sendEmailWithAttachments(
      ctx,
      sampleOutgoingEmail(notificationId, "att_bad_json"),
      [SAMPLE_ATTACHMENT],
    );

    const badJsonError = Result.isFailure(badJsonResult) ? badJsonResult.failure : null;

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(badJsonError).toBeInstanceOf(ResendProviderUnavailableError);
    expect(badJsonError).toMatchObject({
      operation: "postEmailToResend",
      reason: "InvalidResponse",
      status: 200,
    });
    expect(badJsonError?.cause).toBeInstanceOf(JsonParseError);

    fetchMock.mockResolvedValueOnce(Response.json({ unexpected: true }));

    const unexpectedPayloadResult = await sendEmailWithAttachments(
      ctx,
      sampleOutgoingEmail(notificationId, "att_unexpected_payload"),
      [SAMPLE_ATTACHMENT],
    );

    const unexpectedPayloadError = Result.isFailure(unexpectedPayloadResult)
      ? unexpectedPayloadResult.failure
      : null;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(unexpectedPayloadError).toBeInstanceOf(ResendProviderUnavailableError);
    expect(unexpectedPayloadError).toMatchObject({
      operation: "postEmailToResend",
      reason: "InvalidResponse",
      status: 200,
    });
  });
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

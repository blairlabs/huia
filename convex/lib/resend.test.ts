/// <reference types="vite/client" />
import { register as registerResend } from "@convex-dev/resend/test";
import { Result } from "effect";
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vite-plus/test";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { EmailConfigError, sendEmail } from "@/convex/lib/resend";
import schema from "@/convex/schema";
import { insertOrganization } from "@/convex/test/huiaFixtures";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

afterEach(() => {
  vi.unstubAllEnvs();
});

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

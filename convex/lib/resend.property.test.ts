/// <reference types="vite/client" />
import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { afterAll, beforeAll, expect, vi } from "vite-plus/test";
import { emailSuppressionAddress } from "@/convex/lib/emailSuppressions";
import { sendEmail } from "@/convex/lib/resend";
import schema from "@/convex/schema";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { deleteAllDocuments } from "@/convex/test/huiaFixtures.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import { shouldNeverHappen } from "@/shared/defects";
import { asId } from "@/shared/ids";
import { personSchema } from "@/shared/person";
import {
  propertyOptions,
  storedName,
  typedEmail,
  typedText,
} from "@/shared/typed-text-test-helper";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

const QUOTED_NAME_AND_ADDRESS = /^"((?:[^"\\]|\\.)*)" <([^<>]*)>$/u;

const CONTROL_CHARACTER = /\p{Cc}/u;

function onOneLine(text: string) {
  return text.replaceAll(/\p{Cc}/gu, " ");
}

let t: TestConvexApp;

beforeAll(() => {
  t = convexTest(schema, modules);
  vi.stubEnv("CONVEX_SITE_URL", "http://127.0.0.1:3211");
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
});

afterAll(() => {
  vi.unstubAllEnvs();
});

it.effect.prop(
  "a typed name or subject stays inside its own email header",
  { name: storedName(typedText), email: typedEmail, subject: storedName(typedText) },
  ({ name, email, subject }) =>
    Effect.promise(async () => {
      const address = personSchema.parse({ name, email }).email;

      const outbox = await t.run(async (ctx) => {
        await deleteAllDocuments(ctx);

        const sent = await sendEmail(ctx, {
          to: address,
          toName: name,
          replyTo: null,
          subject,
          html: "<p>Hello</p>",
          seed: {
            purpose: "notification-test",
            notificationId: asId<"notifications">("test"),
            testId: "test",
          },
        });

        if (Result.isFailure(sent)) shouldNeverHappen(sent.failure.message);

        return (
          (await ctx.db.query("devOutbox").first()) ?? shouldNeverHappen("No email was captured")
        );
      });

      const [, quotedName, recipient] = QUOTED_NAME_AND_ADDRESS.exec(outbox.to) ?? [];

      expect(outbox.to).not.toMatch(CONTROL_CHARACTER);
      expect(quotedName?.replaceAll(/\\(.)/gu, "$1")).toBe(onOneLine(name));
      expect(recipient).toBe(address);
      expect(emailSuppressionAddress(outbox.to)).toBe(address);
      expect(outbox.subject).toBe(onOneLine(subject));
    }),
  propertyOptions(60),
);

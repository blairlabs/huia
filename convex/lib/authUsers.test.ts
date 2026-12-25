/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { components } from "@/convex/_generated/api";
import { UnverifiedSsoEmailError, upsertAuthUser } from "@/convex/lib/authUsers";
import { registerBetterAuth } from "@/convex/test/betterAuth.testHelper";
import schema from "@/convex/schema";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

const authModules = import.meta.glob("/convex/betterAuth/**/*.ts");

function setUp() {
  const t = convexTest(schema, modules);
  registerBetterAuth(t, authModules);

  return t;
}

test("upsertAuthUser creates a verified user once and then returns the same ID", async () => {
  const t = setUp();

  await t.run(async (ctx) => {
    const created = await upsertAuthUser(ctx, "ada@example.com", "Ada");
    const again = await upsertAuthUser(ctx, "ada@example.com", "Ada");

    expect(Result.isSuccess(created)).toBe(true);
    expect(again).toEqual(created);
  });
});

test("upsertAuthUser returns a typed error for an unverified single sign-on user", async () => {
  const t = setUp();

  await t.run(async (ctx) => {
    const now = Date.now();

    const squatter = await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: "user",
        data: {
          email: "ada@example.com",
          name: "Squatter",
          emailVerified: false,
          createdAt: now,
          updatedAt: now,
        },
      },
    });

    const upserted = await upsertAuthUser(ctx, "ada@example.com", "Ada");
    const failure = Result.isFailure(upserted) ? upserted.failure : null;

    expect(failure).toBeInstanceOf(UnverifiedSsoEmailError);
    expect(failure).toMatchObject({
      operation: "upsertAuthUser",
      reason: "UnverifiedEmail",
      authUserId: squatter._id,
    });
  });
});

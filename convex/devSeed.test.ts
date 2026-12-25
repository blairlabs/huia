/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { internal } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { registerBetterAuth } from "@/convex/test/betterAuth.testHelper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const authModules = import.meta.glob("./betterAuth/**/*.ts");

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

test("the dev seed fills a local deployment once, and reset clears its records and files", async () => {
  const t = convexTest(schema, modules);

  registerBetterAuth(t, authModules);

  const stored = async () =>
    await t.run(async (ctx) => ({
      event: (await ctx.db.query("events").first()) !== null,
      dispute: (await ctx.db.query("paymentDisputes").first()) !== null,
      file: (await ctx.db.system.query("_storage").first()) !== null,
    }));

  await expect(t.action(internal.dev.seed.seed, {})).resolves.toEqual({ seeded: true });
  await expect(stored()).resolves.toEqual({ event: true, dispute: true, file: true });
  await expect(t.action(internal.dev.seed.seed, {})).resolves.toEqual({ seeded: false });

  await t.action(internal.dev.seed.reset, {});

  await expect(stored()).resolves.toEqual({ event: false, dispute: false, file: false });
});

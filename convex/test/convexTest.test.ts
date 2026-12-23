import {
  defineSchema,
  internalActionGeneric,
  internalMutationGeneric,
  makeFunctionReference,
} from "convex/server";
import type { FunctionReference } from "convex/server";
import { v } from "convex/values";
import { describe, expect, it } from "vite-plus/test";
import { convexTest } from "@/convex/test/convexTest.testHelper";

const LATER_MS = 20;

const runs: string[] = [];
const slowActionStarted = Promise.withResolvers<void>();

const record = makeFunctionReference<"mutation", { name: string }>("jobs:record");
const runSlowly = makeFunctionReference<"action">("jobs:runSlowly");

async function wait(ms: number): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

const modules = {
  "./_generated/api.ts": () => Promise.resolve({}),
  "./jobs.ts": () =>
    Promise.resolve({
      record: internalMutationGeneric({
        args: { name: v.string() },
        handler: (_ctx, { name }) => {
          runs.push(name);
        },
      }),
      scheduleRecord: internalMutationGeneric({
        args: { name: v.string() },
        handler: async (ctx, { name }) => {
          await ctx.scheduler.runAfter(0, record, { name });
        },
      }),
      runSlowly: internalActionGeneric({
        args: {},
        handler: async (ctx) => {
          slowActionStarted.resolve();
          await wait(LATER_MS);
          await ctx.scheduler.runAfter(0, record, { name: "scheduled by the slow action" });
          runs.push("slow action ended");
        },
      }),
    }),
};

/** The second test checks what the first one left behind, so they keep this order. */
describe("scheduled functions a test leaves behind", { shuffle: false }, () => {
  it("have not run when the test ends", async () => {
    const t = convexTest(defineSchema({}), modules);

    const child = t.registerComponent<{
      jobs: { scheduleRecord: FunctionReference<"mutation", "internal", { name: string }> };
    }>("child", defineSchema({}), modules);

    await t.run(async (ctx) => await ctx.scheduler.runAfter(0, runSlowly));
    await slowActionStarted.promise;

    await t.run(async (ctx) => {
      await ctx.scheduler.runAfter(0, record, { name: "due now" });
      await ctx.scheduler.runAfter(LATER_MS, record, { name: "due later" });
      await ctx.runMutation(child.jobs.scheduleRecord, { name: "due in a component" });
    });

    expect(runs).toEqual([]);
  });

  it("do not run during the next test, and one that had started has ended", async () => {
    expect(runs).toEqual(["slow action ended"]);

    await wait(LATER_MS * 3);

    expect(runs).toEqual(["slow action ended"]);
  });
});

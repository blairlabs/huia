import {
  defineSchema,
  internalActionGeneric,
  internalMutationGeneric,
  makeFunctionReference,
} from "convex/server";
import type { FunctionReference } from "convex/server";
import { v } from "convex/values";
import { afterAll, afterEach, expect, test, vi } from "vite-plus/test";
import { convexTest } from "@/convex/test/convexTest.testHelper";

const LATER_MS = 20;

const runs: string[] = [];
const cleanupStarted = Promise.withResolvers<void>();

const record = makeFunctionReference<"mutation", { name: string }>("jobs:record");
const runSlowly = makeFunctionReference<"action", { name: string }>("jobs:runSlowly");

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
          await ctx.scheduler.runAfter(LATER_MS * 2, record, { name });
        },
      }),
      runSlowly: internalActionGeneric({
        args: { name: v.string() },
        handler: async (ctx, { name }) => {
          runs.push(`${name} started`);
          await cleanupStarted.promise;
          await ctx.scheduler.runAfter(0, record, { name: `scheduled by ${name}` });
          runs.push(`${name} ended`);
        },
      }),
    }),
};

/** Lets the started actions continue once the helper's own `afterEach`, which runs after this one, is cleaning up. */
afterEach(() => {
  setTimeout(cleanupStarted.resolve, LATER_MS);
});

/** Stands in for the next test: any function that runs from here on has outlived its own test. */
afterAll(async () => {
  const runsDuringTest = [...runs];
  await wait(LATER_MS * 3);

  // eslint-disable-next-line vitest/no-standalone-expect -- The cleanup under test runs after the test body, so only a later hook can see its result.
  expect(runs).toEqual(runsDuringTest);
});

test("scheduled functions left in an app or its components do not outlive their test", async () => {
  const canceledApp = convexTest(defineSchema({}), modules);

  const canceledJobId = await canceledApp.run(
    async (ctx) => await ctx.scheduler.runAfter(0, runSlowly, { name: "canceled action" }),
  );

  const app = convexTest(defineSchema({}), modules);

  const child = app.registerComponent<{
    jobs: { scheduleRecord: FunctionReference<"mutation", "internal", { name: string }> };
  }>("child", defineSchema({}), modules);

  await app.run(async (ctx) => await ctx.scheduler.runAfter(0, runSlowly, { name: "slow action" }));

  await vi.waitFor(() => {
    expect(runs).toEqual(["canceled action started", "slow action started"]);
  });

  await canceledApp.run(async (ctx) => {
    await ctx.scheduler.cancel(canceledJobId);
  });
  await app.run(async (ctx) => {
    await ctx.scheduler.runAfter(0, record, { name: "due now" });
    await ctx.scheduler.runAfter(LATER_MS * 2, record, { name: "due later" });
    await ctx.runMutation(child.jobs.scheduleRecord, { name: "due later in a component" });
  });
});

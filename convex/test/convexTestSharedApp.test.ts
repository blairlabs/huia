import { defineSchema, internalMutationGeneric, makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import { afterAll, beforeAll, expect, test, vi } from "vite-plus/test";
import { convexTest } from "@/convex/test/convexTest.testHelper";

const record = makeFunctionReference<"mutation", { name: string }>("jobs:record");

const modules = {
  "./_generated/api.ts": () => Promise.resolve({}),
  "./jobs.ts": () =>
    Promise.resolve({
      record: internalMutationGeneric({ args: { name: v.string() }, handler: () => {} }),
    }),
};

const createApp = () => convexTest(defineSchema({}), modules);

let sharedApp: ReturnType<typeof createApp>;

/** The jobs this file's tests scheduled, fewer than all when a filter skips some tests. */
const scheduled: string[] = [];

/** Fake timers keep the canceled functions' timers from outliving the file. */
beforeAll(() => {
  vi.useFakeTimers();
  sharedApp = createApp();
});

/** The state of each function scheduled in the shared app. */
async function scheduledStates(): Promise<string[]> {
  return await sharedApp.run(async (ctx) => {
    const kinds: string[] = [];

    for await (const job of ctx.db.system.query("_scheduled_functions")) kinds.push(job.state.kind);

    return kinds;
  });
}

/** Runs after the cleanup that follows each test, while the app, which every test here shares, is still open. */
afterAll(async () => {
  try {
    // eslint-disable-next-line vitest/no-standalone-expect -- The cleanup under test runs after the test body, so only a later hook can see its result.
    expect(await scheduledStates()).toEqual(scheduled.map(() => "canceled"));
  } finally {
    vi.useRealTimers();
  }
});

test.each(["first", "second"])(
  "a function the %s test schedules in an app that a file's tests share does not outlive that test",
  async (name) => {
    await sharedApp.run(async (ctx) => {
      await ctx.scheduler.runAfter(60_000, record, { name });
    });

    scheduled.push(name);

    expect((await scheduledStates()).filter((state) => state === "pending")).toEqual(["pending"]);
  },
);

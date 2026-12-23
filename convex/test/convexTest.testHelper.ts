import { convexTest as createConvexTest } from "convex-test";
import type { TestConvex, TestConvexForDataModel } from "convex-test";
import type { GenericDataModel, GenericSchema, SchemaDefinition } from "convex/server";
import { afterEach } from "vite-plus/test";

type TestModules = Parameters<ReturnType<typeof createConvexTest>["registerComponent"]>[2];

type RunInTestApp = TestConvexForDataModel<GenericDataModel>["run"];

/** What `convex-test` returns but leaves out of its types: `run` for the component at a path, where the app itself is `""`. */
type ComponentRunner = {
  readonly runInComponent: (
    componentPath: string,
    handler: Parameters<RunInTestApp>[0],
  ) => ReturnType<RunInTestApp>;
};

type DiscardScheduledFunctions = () => Promise<void>;

const discardsForRunningTest = new Set<DiscardScheduledFunctions>();

/** Vitest runs the last registered `afterEach` first, so this one follows the test file's own, which may still use the app. */
afterEach(async () => {
  const discards = [...discardsForRunningTest];
  discardsForRunningTest.clear();

  for (const discard of discards) await discard();
});

/**
 * Creates a `convex-test` app whose scheduled functions end with the test that created it.
 *
 * `convex-test` runs scheduled functions on timers, so one that a test leaves behind would run during the next test, with that test's environment and log capture. When the test ends, this cancels the functions that have not started, in the app and in its components, and waits for the ones that have. To see a scheduled function's effects, wait for it with `finishAllScheduledFunctions`.
 *
 * Create one app per test: an app shared between tests is only cleaned up after the first.
 */
export function convexTest<Schema extends GenericSchema>(
  schema: SchemaDefinition<Schema, boolean>,
  modules: TestModules,
): TestConvex<SchemaDefinition<Schema, boolean>> {
  // SAFETY: convex-test spreads every method of its internal accessor, `runInComponent` included, into the app it returns. If an upgrade removes it, every Convex test fails with "is not a function".
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- convex-test does not type runInComponent; see above.
  const app = createConvexTest(schema, modules) as TestConvex<SchemaDefinition<Schema, boolean>> &
    ComponentRunner;

  const componentPaths = [""];

  async function cancelScheduledFunctions(componentPath: string): Promise<boolean> {
    let foundUnfinished = false;

    await app.runInComponent(componentPath, async (ctx) => {
      for await (const job of ctx.db.system.query("_scheduled_functions")) {
        if (job.state.kind === "pending") await ctx.scheduler.cancel(job._id);

        if (job.state.kind === "pending" || job.state.kind === "inProgress") foundUnfinished = true;
      }
    });

    return foundUnfinished;
  }

  /** Repeats because a function that had already started can schedule more. */
  async function discardScheduledFunctions(): Promise<void> {
    let foundUnfinished = true;

    while (foundUnfinished) {
      foundUnfinished = false;

      for (const componentPath of componentPaths) {
        if (await cancelScheduledFunctions(componentPath)) foundUnfinished = true;
      }

      await app.finishInProgressScheduledFunctions();
    }
  }

  discardsForRunningTest.add(discardScheduledFunctions);

  return {
    ...app,
    registerComponent: (componentPath, componentSchema, componentModules) => {
      componentPaths.push(componentPath);

      return app.registerComponent(componentPath, componentSchema, componentModules);
    },
  };
}

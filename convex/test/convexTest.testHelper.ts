import { convexTest as createConvexTest } from "convex-test";
import type { TestConvex } from "convex-test";
import type {
  GenericDataModel,
  GenericMutationCtx,
  GenericSchema,
  SchemaDefinition,
} from "convex/server";
import { TestRunner, onTestFinished } from "vite-plus/test";

type TestModules = Parameters<ReturnType<typeof createConvexTest>["registerComponent"]>[2];

/** What `convex-test` returns but leaves out of its types: `run` for the component at a path, where the app itself is `""`. */
type ComponentRunner = {
  readonly runInComponent: <Output>(
    componentPath: string,
    handler: (ctx: GenericMutationCtx<GenericDataModel>) => Promise<Output>,
  ) => Promise<Output>;
};

/** `convex-test`'s limits option, which it does not export: `true` for Convex's defaults, or specific limits such as `{ functionsScheduled: 5 }`. */
type TransactionLimits = NonNullable<Parameters<typeof createConvexTest>[0]>["transactionLimits"];

type DiscardScheduledFunctions = () => Promise<void>;

declare global {
  /** Apps created outside a test, in a `beforeAll` hook, which every test of their file shares. Kept on `globalThis` so that a copy of this module loaded after `vi.resetModules()` registers its apps where the setup file's copy ends them. */
  var __HUIA_CONVEX_APPS_SHARED_BY_FILE__: Set<DiscardScheduledFunctions> | undefined;
}

globalThis.__HUIA_CONVEX_APPS_SHARED_BY_FILE__ ??= new Set();

const appsSharedByFile = globalThis.__HUIA_CONVEX_APPS_SHARED_BY_FILE__;

/** Ends the scheduled functions of every app created outside a test. `testFileSetup.testHelper.ts` calls it after each test, and with `fileEnded` once the file's tests are done, when the apps are forgotten. */
export async function discardScheduledFunctionsOfSharedApps(fileEnded: boolean): Promise<void> {
  const discards = [...appsSharedByFile];

  if (fileEnded) appsSharedByFile.clear();

  for (const discard of discards) await discard();
}

/**
 * Creates a `convex-test` app whose scheduled functions end with the test that created it.
 *
 * `convex-test` runs scheduled functions on timers, so one that a test leaves behind would run during the next test, with that test's environment and log capture. When the test ends, this cancels the functions that have not started, in the app and in its components, and waits for the ones that have. To see a scheduled function's effects, wait for it with `finishAllScheduledFunctions`.
 *
 * Create one app per test, in the test or a `beforeEach` hook. Its cleanup runs after the test's `afterEach` hooks, which may still use the app. An app created in a `beforeAll` hook is shared by the file's tests: it is cleaned up after each of them and forgotten when the file ends, so none of its functions runs in the next file of a reused worker.
 *
 * Pass `transactionLimits: true` to make each transaction throw when it exceeds a Convex limit on documents or bytes read or written, as a deployment does, or specific lower limits to make a transaction exceed one on purpose.
 */
export function convexTest<Schema extends GenericSchema>(
  schema: SchemaDefinition<Schema, boolean>,
  modules: TestModules,
  { transactionLimits = false }: { transactionLimits?: TransactionLimits } = {},
): TestConvex<SchemaDefinition<Schema, boolean>> {
  // SAFETY: convex-test spreads every method of its internal accessor, `runInComponent` included, into the app it returns. If an upgrade removes it, every Convex test fails with "is not a function".
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- convex-test does not type runInComponent; see above.
  const app = createConvexTest({ schema, modules, transactionLimits }) as TestConvex<
    SchemaDefinition<Schema, boolean>
  > &
    ComponentRunner;

  const componentPaths = [""];

  /** Cancels every function that has not started, and returns how many the test has ever scheduled. */
  async function cancelPendingFunctions(): Promise<number> {
    let scheduledCount = 0;

    for (const componentPath of componentPaths) {
      scheduledCount += await app.runInComponent(componentPath, async (ctx) => {
        let componentCount = 0;

        for await (const job of ctx.db.system.query("_scheduled_functions")) {
          componentCount += 1;

          if (job.state.kind === "pending") await ctx.scheduler.cancel(job._id);
        }

        return componentCount;
      });
    }

    return scheduledCount;
  }

  /** Repeats until the count stops growing, because a function that had already started can schedule more in any component. */
  async function discardScheduledFunctions(): Promise<void> {
    let previousCount = -1;
    let scheduledCount = await cancelPendingFunctions();

    while (scheduledCount > previousCount) {
      previousCount = scheduledCount;
      await app.finishInProgressScheduledFunctions();
      scheduledCount = await cancelPendingFunctions();
    }
  }

  if (TestRunner.getCurrentTest() === undefined) appsSharedByFile.add(discardScheduledFunctions);
  else onTestFinished(discardScheduledFunctions);

  return {
    ...app,
    registerComponent: (componentPath, componentSchema, componentModules) => {
      componentPaths.push(componentPath);

      return app.registerComponent(componentPath, componentSchema, componentModules);
    },
  };
}

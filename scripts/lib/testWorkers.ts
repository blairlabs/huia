/// <reference types="node" />
/** Fraction of the cores a local test run uses when `HUIA_TEST_WORKERS` is unset. Parallel agent worktrees each run the suite, so Vitest's default of every core but one oversubscribes the machine and fills swap. */
const LOCAL_TEST_WORKERS = "50%";

/**
 * Pick Vitest's `maxWorkers`: `HUIA_TEST_WORKERS` when set (a count such as `4` or a share of the cores such as `75%`), Vitest's own default in CI, else half the cores. A `--maxWorkers` flag still overrides it.
 */
export function testMaxWorkers(env: NodeJS.ProcessEnv): string | undefined {
  const override = env.HUIA_TEST_WORKERS?.trim();

  if (override) return override;

  if (env.CI) return undefined;

  return LOCAL_TEST_WORKERS;
}

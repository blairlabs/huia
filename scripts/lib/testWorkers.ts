/// <reference types="node" />
/** Share of the cores a local test run uses. Parallel agent worktrees each run the suite, so Vitest's default of every core but one oversubscribes the machine and fills swap. */
const LOCAL_TEST_WORKERS = "50%";

/**
 * Pick Vitest's `maxWorkers`: Vitest's own default in CI (`CI` set to anything but `false`), else half the cores. A `--maxWorkers` flag or `VITEST_MAX_WORKERS` (a count) overrides it. Vitest applies `VITEST_MAX_WORKERS` last, so while it is set it also beats `--maxWorkers` and `--no-file-parallelism`: unset it to run serially.
 */
export function testMaxWorkers(env: NodeJS.ProcessEnv): string | undefined {
  const isCI = Boolean(env.CI) && env.CI !== "false";

  return isCI ? undefined : LOCAL_TEST_WORKERS;
}

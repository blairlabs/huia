import path from "node:path";
import { Data, Effect } from "effect";
import { acquireMachineLock } from "./machineLock.ts";
import type { LockHolder } from "./machineLock.ts";
import { runCommand } from "./runCommand.ts";

/** Failure returned when Git cannot say where the repository's own files are, so its worktrees have nowhere to share a lock. */
export class GitDirectoryError extends Data.TaggedError("GitDirectoryError")<{
  readonly operation: "findGitDirectory";
  readonly reason: "NotFound";
  readonly message: string;
}> {}

/**
 * Takes the lock `name`, shared by every worktree of the repository at `root`, until the scope closes, calling `onWait` once if another worktree holds it.
 *
 * The lock is in the Git directory the worktrees share. The temporary directory would not do, because some agents get one of their own.
 *
 * @returns Nothing once the lock is held, `CommandSpawnError` when Git cannot be started, `GitDirectoryError` when `root` is not in a repository, or the failures of `acquireMachineLock`.
 */
export const acquireWorktreeLock = Effect.fn("acquireWorktreeLock")(function* (
  name: string,
  root: string,
  onWait: (holder: LockHolder) => void,
) {
  const { code, stdout, stderr } = yield* runCommand(
    "git",
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    { cwd: root },
  );

  if (code !== 0) {
    return yield* new GitDirectoryError({
      operation: "findGitDirectory",
      reason: "NotFound",
      message: `The Git directory of ${root} could not be found. ${stderr.trim()}`,
    });
  }

  yield* acquireMachineLock(path.join(stdout.trim(), `${name}.lock`), root, onWait);
});

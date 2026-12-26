/// <reference types="node" />
import { randomUUID } from "node:crypto";
import { readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Data, Effect, FileSystem, Result } from "effect";
import { parseJson } from "../../shared/json.ts";
import { errnoCode, failWithErrno } from "./errno.ts";

/** Lock shared by `pnpm check:changed`, `pnpm test` and `pnpm lint`, so only one of them runs on the machine at a time; two at once exhaust memory. It keeps the name it had when only `check:changed` took it, so worktrees on older commits still share it. */
export const MACHINE_LOCK_PATH = path.join(tmpdir(), "huia-check-changed.lock");

/** Environment variable set for a command that runs while its parent holds the machine lock, so a nested heavy command runs at once instead of waiting for its own parent. */
export const MACHINE_LOCK_HELD_ENV = "HUIA_MACHINE_LOCK_HELD";

const POLL_MS = 500;
const STALE_GUARD_MS = 10_000;

/** Temporary files `tryLink` has not removed yet, for the process `exit` hook. */
const pendingTempFiles = new Set<string>();

/** Metadata stored in a machine lockfile identifying the owning process and label. */
export type LockHolder = { pid: number; label: string };

/** Failure returned when a lockfile exists but could not be read, so its holder is unknown and the lock must be left in place. */
export class LockReadError extends Data.TaggedError("LockReadError")<{
  readonly operation: "readHolder";
  readonly reason: "ReadFailed";
  readonly lockPath: string;
  readonly errorCode: string | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Failure returned when a lockfile could not be created for a reason other than another process already holding it. */
export class LockWriteError extends Data.TaggedError("LockWriteError")<{
  readonly operation: "tryLink";
  readonly reason: "WriteFailed";
  readonly lockPath: string;
  readonly errorCode: string | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

type HolderState = LockHolder | "missing" | "invalid";

function isLockHolder(value: unknown): value is LockHolder {
  return (
    typeof value === "object" &&
    value !== null &&
    "pid" in value &&
    typeof value.pid === "number" &&
    "label" in value &&
    typeof value.label === "string"
  );
}

function parseHolder(text: string): LockHolder | "invalid" {
  const parsed = parseJson(text);

  return Result.isSuccess(parsed) && isLockHolder(parsed.success) ? parsed.success : "invalid";
}

/**
 * Read the holder recorded in `lockPath`.
 *
 * @returns The holder, `"missing"` when the file does not exist, `"invalid"` when its content is not a holder record, or `LockReadError` when the file exists but could not be read.
 */
const readHolder = Effect.fnUntraced(function* (lockPath: string) {
  const fs = yield* FileSystem.FileSystem;

  return yield* fs.readFileString(lockPath).pipe(
    Effect.map((text): HolderState => parseHolder(text)),
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("missing" as const)),
    Effect.catchTag(
      "PlatformError",
      failWithErrno(
        ({ errorCode, cause }) =>
          new LockReadError({
            operation: "readHolder",
            reason: "ReadFailed",
            lockPath,
            errorCode,
            message: `The lock at ${lockPath} could not be read (${errorCode ?? "unknown error"}), so it was left in place. Fix its permissions or delete it, then retry.`,
            cause,
          }),
      ),
    ),
  );
});

function isAlive(pid: number): boolean {
  const signalled = Result.try({ try: () => process.kill(pid, 0), catch: errnoCode });

  return Result.isSuccess(signalled) || signalled.failure === "EPERM";
}

/** Synchronous `node:fs`, because a `FileSystem` removal still queued when the process exits could run after another process takes the lock, and delete it. */
function removeFile(file: string): Effect.Effect<void> {
  return Effect.sync(() => rmSync(file, { force: true }));
}

/**
 * Create `lockPath` for `holder` by linking a complete file into place, so other processes never read a partial one.
 *
 * The temporary file's name is unique because two fibers sharing one would write through the link into a held lock.
 *
 * @returns Whether the lock was created, `false` when it already exists, or `LockWriteError` when it cannot be created.
 */
const tryLink = Effect.fnUntraced(function* (lockPath: string, holder: LockHolder) {
  const fs = yield* FileSystem.FileSystem;
  const temp = `${lockPath}.${holder.pid}.${randomUUID()}`;

  pendingTempFiles.add(temp);

  return yield* fs.writeFileString(temp, JSON.stringify(holder)).pipe(
    Effect.andThen(fs.link(temp, lockPath)),
    Effect.as(true),
    Effect.catchReason("PlatformError", "AlreadyExists", () => Effect.succeed(false)),
    Effect.catchTag(
      "PlatformError",
      failWithErrno(
        ({ errorCode, cause }) =>
          new LockWriteError({
            operation: "tryLink",
            reason: "WriteFailed",
            lockPath,
            errorCode,
            message: `The lock at ${lockPath} could not be created (${errorCode ?? "unknown error"}). Fix the directory permissions and retry.`,
            cause,
          }),
      ),
    ),
    Effect.ensuring(
      Effect.andThen(
        removeFile(temp),
        Effect.sync(() => pendingTempFiles.delete(temp)),
      ),
    ),
  );
});

function reclaimGuardPath(lockPath: string): string {
  return `${lockPath}.reclaim`;
}

function isStale(current: HolderState): boolean {
  if (current === "missing") return false;

  return current === "invalid" || !isAlive(current.pid);
}

/** Check the guard's age and remove it in one synchronous step, so the check cannot go out of date while a `FileSystem` result waits to be delivered. */
function removeStaleGuard(guard: string): Effect.Effect<void> {
  return Effect.sync(() => {
    const modifiedAt = statSync(guard, { throwIfNoEntry: false })?.mtimeMs;

    if (modifiedAt === undefined) return;

    // eslint-disable-next-line effecttsgo/global-date-in-effect -- the file system stamps the guard with the real time, which a test clock would not match.
    if (Date.now() - modifiedAt > STALE_GUARD_MS) rmSync(guard, { force: true });
  });
}

/**
 * Guardedly remove `lockPath` if its holder is invalid or dead.
 *
 * @returns `false` while another process holds the reclaim guard, `true` once the check ran, `LockReadError` when the lock exists but cannot be read (it is then left in place), or `LockWriteError` when the guard cannot be created.
 */
export const reclaimStaleLock = Effect.fn("reclaimStaleLock")(function* (
  lockPath: string,
  holder: LockHolder,
) {
  const guard = reclaimGuardPath(lockPath);

  if (!(yield* tryLink(guard, holder))) {
    yield* removeStaleGuard(guard);

    return false;
  }

  yield* readHolder(lockPath).pipe(
    Effect.flatMap((current) => (isStale(current) ? removeFile(lockPath) : Effect.void)),
    Effect.ensuring(removeFile(guard)),
  );

  return true;
}, Effect.uninterruptible);

const pollDelay = Effect.interruptible(Effect.sleep(POLL_MS));

const waitForLock = Effect.fnUntraced(function* (
  lockPath: string,
  holder: LockHolder,
  onWait: (holder: LockHolder) => void,
) {
  let announced = false;

  while (!(yield* tryLink(lockPath, holder))) {
    const current = yield* readHolder(lockPath);

    if (current === "missing") continue;

    if (current === "invalid" || !isAlive(current.pid)) {
      if (!(yield* reclaimStaleLock(lockPath, holder))) yield* pollDelay;
      continue;
    }

    if (!announced) {
      onWait(current);
      announced = true;
    }

    yield* pollDelay;
  }
});

/** Remove `lockPath` if this process holds it. Synchronous `node:fs`, because it also runs from the process `exit` event, which waits for nothing. */
function releaseOwnLock(lockPath: string): void {
  const text = Result.try(() => readFileSync(lockPath, "utf8"));

  if (Result.isFailure(text)) return;
  const current = parseHolder(text.success);

  if (current !== "invalid" && current.pid === process.pid) rmSync(lockPath, { force: true });
}

/** Remove everything this process leaves around `lockPath` when it exits partway through an attempt. Temporary files go first, so a link still in flight fails instead of leaving a lock behind. */
function cleanUpAtExit(lockPath: string): void {
  for (const temp of pendingTempFiles) rmSync(temp, { force: true });
  releaseOwnLock(reclaimGuardPath(lockPath));
  releaseOwnLock(lockPath);
}

/**
 * Atomically acquire `lockPath` for `label` until the scope closes, calling `onWait` once if blocked by a live holder.
 *
 * `process.exit` closes no scope, so the lock and any unfinished attempt are also cleaned up on the process `exit` event. Only the wait between attempts can be interrupted.
 *
 * @returns Nothing once the lock is held, `LockReadError` when the existing lock cannot be read, or `LockWriteError` when the lock cannot be created.
 */
export const acquireMachineLock = Effect.fn("acquireMachineLock")(function* (
  lockPath: string,
  label: string,
  onWait: (holder: LockHolder) => void,
) {
  const onExit = () => cleanUpAtExit(lockPath);

  yield* Effect.acquireRelease(
    Effect.sync(() => process.on("exit", onExit)),
    () => Effect.sync(() => process.off("exit", onExit)),
  );
  yield* Effect.acquireRelease(waitForLock(lockPath, { pid: process.pid, label }, onWait), () =>
    Effect.sync(() => releaseOwnLock(lockPath)),
  );
});

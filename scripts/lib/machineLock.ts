/// <reference types="node" />
import { linkSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { Data, Result } from "effect";
import { parseJson } from "../../shared/json.ts";
import { errnoCode } from "./errno.ts";

const POLL_MS = 500;
const STALE_GUARD_MS = 10_000;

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

/**
 * Read the holder recorded in `lockPath`.
 *
 * @returns The holder, `"missing"` when the file does not exist, `"invalid"` when its content is not a holder record, or `LockReadError` when the file exists but could not be read.
 */
function readHolder(lockPath: string): Result.Result<HolderState, LockReadError> {
  let text: string;

  try {
    text = readFileSync(lockPath, "utf8");
  } catch (cause) {
    const errorCode = errnoCode(cause);

    if (errorCode === "ENOENT") return Result.succeed("missing");

    return Result.fail(
      new LockReadError({
        operation: "readHolder",
        reason: "ReadFailed",
        lockPath,
        errorCode,
        message: `The lock at ${lockPath} could not be read (${errorCode ?? "unknown error"}), so it was left in place. Fix its permissions or delete it, then retry.`,
        cause,
      }),
    );
  }

  const parsed = parseJson(text);

  return Result.succeed(
    Result.isSuccess(parsed) && isLockHolder(parsed.success) ? parsed.success : "invalid",
  );
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch (cause) {
    return errnoCode(cause) === "EPERM";
  }
}

function tryLink(lockPath: string, holder: LockHolder): Result.Result<boolean, LockWriteError> {
  const temp = `${lockPath}.${holder.pid}`;

  try {
    writeFileSync(temp, JSON.stringify(holder));
    linkSync(temp, lockPath);

    return Result.succeed(true);
  } catch (cause) {
    const errorCode = errnoCode(cause);

    if (errorCode === "EEXIST") return Result.succeed(false);

    return Result.fail(
      new LockWriteError({
        operation: "tryLink",
        reason: "WriteFailed",
        lockPath,
        errorCode,
        message: `The lock at ${lockPath} could not be created (${errorCode ?? "unknown error"}). Fix the directory permissions and retry.`,
        cause,
      }),
    );
  } finally {
    rmSync(temp, { force: true });
  }
}

function isStale(current: HolderState): boolean {
  if (current === "missing") return false;

  return current === "invalid" || !isAlive(current.pid);
}

/**
 * Guardedly remove `lockPath` if its holder is invalid or dead.
 *
 * @returns `false` while another process holds the reclaim guard, `true` once the check ran, `LockReadError` when the lock exists but cannot be read (it is then left in place), or `LockWriteError` when the guard cannot be created.
 */
export function reclaimStaleLock(
  lockPath: string,
  holder: LockHolder,
): Result.Result<boolean, LockReadError | LockWriteError> {
  const guard = `${lockPath}.reclaim`;
  const guarded = tryLink(guard, holder);

  if (Result.isFailure(guarded)) return guarded;

  if (!guarded.success) {
    const age = Date.now() - (statSync(guard, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());

    if (age > STALE_GUARD_MS) rmSync(guard, { force: true });

    return Result.succeed(false);
  }

  try {
    const current = readHolder(lockPath);

    if (Result.isFailure(current)) return Result.fail(current.failure);

    if (isStale(current.success)) rmSync(lockPath, { force: true });
  } finally {
    rmSync(guard, { force: true });
  }

  return Result.succeed(true);
}

/**
 * Atomically acquire `lockPath` for `label`, calling `onWait` once if blocked by a live holder.
 *
 * @returns A release callback also hooked to process exit, `LockReadError` when the existing lock cannot be read, or `LockWriteError` when the lock cannot be created.
 */
export async function acquireMachineLock(
  lockPath: string,
  label: string,
  onWait: (holder: LockHolder) => void,
): Promise<Result.Result<() => void, LockReadError | LockWriteError>> {
  const holder: LockHolder = { pid: process.pid, label };
  let announced = false;

  for (;;) {
    const linked = tryLink(lockPath, holder);

    if (Result.isFailure(linked)) return Result.fail(linked.failure);

    if (linked.success) break;

    const read = readHolder(lockPath);

    if (Result.isFailure(read)) return Result.fail(read.failure);
    const current = read.success;

    if (current === "missing") continue;

    if (current === "invalid" || !isAlive(current.pid)) {
      const reclaimed = reclaimStaleLock(lockPath, holder);

      if (Result.isFailure(reclaimed)) return Result.fail(reclaimed.failure);

      if (!reclaimed.success) await sleep(POLL_MS);
      continue;
    }

    if (!announced) {
      onWait(current);
      announced = true;
    }

    await sleep(POLL_MS);
  }

  const release = () => {
    const current = readHolder(lockPath);

    if (
      Result.isSuccess(current) &&
      isLockHolder(current.success) &&
      current.success.pid === process.pid
    )
      rmSync(lockPath, { force: true });
    process.off("exit", release);
  };

  process.on("exit", release);

  return Result.succeed(release);
}

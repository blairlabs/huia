/// <reference types="node" />
import { linkSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const POLL_MS = 500;
const STALE_GUARD_MS = 10_000;

/** Metadata stored in a machine lockfile identifying the owning process and label. */
export type LockHolder = { pid: number; label: string };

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

function readHolder(lockPath: string): LockHolder | "missing" | "unreadable" {
  try {
    const parsed: unknown = JSON.parse(readFileSync(lockPath, "utf8"));

    return isLockHolder(parsed) ? parsed : "unreadable";
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "ENOENT"
      ? "missing"
      : "unreadable";
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

function tryLink(lockPath: string, holder: LockHolder): boolean {
  const temp = `${lockPath}.${holder.pid}`;
  writeFileSync(temp, JSON.stringify(holder));

  try {
    linkSync(temp, lockPath);

    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST") return false;
    throw error;
  } finally {
    rmSync(temp, { force: true });
  }
}

function isStale(current: LockHolder | "missing" | "unreadable"): boolean {
  if (current === "missing") return false;

  return current === "unreadable" || !isAlive(current.pid);
}

/** Guardedly remove `lockPath` if its holder is unreadable or dead; returns `false` while another process holds the reclaim guard. */
export function reclaimStaleLock(lockPath: string, holder: LockHolder): boolean {
  const guard = `${lockPath}.reclaim`;

  if (!tryLink(guard, holder)) {
    const age = Date.now() - (statSync(guard, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());

    if (age > STALE_GUARD_MS) rmSync(guard, { force: true });

    return false;
  }

  try {
    if (isStale(readHolder(lockPath))) rmSync(lockPath, { force: true });
  } finally {
    rmSync(guard, { force: true });
  }

  return true;
}

/** Atomically acquire `lockPath` for `label`, calling `onWait` once if blocked by a live holder, and return a release callback also hooked to process exit. */
export async function acquireMachineLock(
  lockPath: string,
  label: string,
  onWait: (holder: LockHolder) => void,
): Promise<() => void> {
  const holder: LockHolder = { pid: process.pid, label };
  let announced = false;

  while (!tryLink(lockPath, holder)) {
    const current = readHolder(lockPath);

    if (current === "missing") continue;

    if (current === "unreadable" || !isAlive(current.pid)) {
      if (!reclaimStaleLock(lockPath, holder)) await sleep(POLL_MS);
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

    if (current !== "missing" && current !== "unreadable" && current.pid === process.pid)
      rmSync(lockPath, { force: true });
    process.off("exit", release);
  };

  process.on("exit", release);

  return release;
}

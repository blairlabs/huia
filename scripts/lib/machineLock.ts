/// <reference types="node" />
import { linkSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const POLL_MS = 500;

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
      rmSync(lockPath, { force: true });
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

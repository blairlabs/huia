import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import {
  acquireMachineLock as acquireResult,
  reclaimStaleLock,
  LockReadError,
  LockWriteError,
} from "./machineLock.ts";
import type { LockHolder } from "./machineLock.ts";

async function acquireMachineLock(
  file: string,
  label: string,
  onWait: (holder: LockHolder) => void,
): Promise<() => void> {
  return Result.getOrThrow(await acquireResult(file, label, onWait));
}

function lockPath(): string {
  return path.join(mkdtempSync(path.join(tmpdir(), "machine-lock-")), "test.lock");
}

function deadPid(): number {
  const child = spawnSync(process.execPath, ["-e", ""]);

  return child.pid ?? Number.MAX_SAFE_INTEGER;
}

test("a second holder waits until the first releases", async () => {
  const lock = lockPath();
  const releaseFirst = await acquireMachineLock(lock, "first", () => {});
  const waits: LockHolder[] = [];
  let acquiredSecond = false;

  const second = acquireMachineLock(lock, "second", (holder) => waits.push(holder)).then(
    (release) => {
      acquiredSecond = true;

      return release;
    },
  );

  await sleep(50);
  expect(acquiredSecond).toBe(false);
  expect(waits).toEqual([{ pid: process.pid, label: "first" }]);

  releaseFirst();
  const releaseSecond = await second;
  expect(JSON.parse(readFileSync(lock, "utf8"))).toEqual({ pid: process.pid, label: "second" });
  releaseSecond();
});

test("a lock left by a process that died is taken over without waiting", async () => {
  const lock = lockPath();
  writeFileSync(lock, JSON.stringify({ pid: deadPid(), label: "crashed" }));
  const waits: LockHolder[] = [];

  const release = await acquireMachineLock(lock, "next", (holder) => waits.push(holder));

  expect(waits).toEqual([]);
  expect(JSON.parse(readFileSync(lock, "utf8"))).toEqual({ pid: process.pid, label: "next" });
  release();
});

test("a reclaim that finds the lock already retaken by a live run leaves it alone", () => {
  const lock = lockPath();
  const live = { pid: process.pid, label: "retaken" };
  writeFileSync(lock, JSON.stringify(live));

  expect(reclaimStaleLock(lock, { pid: process.pid, label: "late" })).toEqual(Result.succeed(true));
  expect(JSON.parse(readFileSync(lock, "utf8"))).toEqual(live);
  expect(existsSync(`${lock}.reclaim`)).toBe(false);
});

test("a stale lock is not deleted while another run is reclaiming it", async () => {
  const lock = lockPath();
  writeFileSync(lock, JSON.stringify({ pid: deadPid(), label: "crashed" }));
  writeFileSync(`${lock}.reclaim`, JSON.stringify({ pid: process.pid, label: "reclaimer" }));
  let acquired = false;

  const next = acquireMachineLock(lock, "next", () => {}).then((release) => {
    acquired = true;

    return release;
  });

  await sleep(100);
  expect(acquired).toBe(false);
  expect(JSON.parse(readFileSync(lock, "utf8"))).toMatchObject({ label: "crashed" });

  rmSync(`${lock}.reclaim`);
  (await next)();
});

test("a reclaim guard left by a crash is cleared after 10 seconds", async () => {
  const lock = lockPath();
  writeFileSync(lock, JSON.stringify({ pid: deadPid(), label: "crashed" }));
  writeFileSync(`${lock}.reclaim`, JSON.stringify({ pid: deadPid(), label: "crashed reclaimer" }));
  const old = new Date(Date.now() - 20_000);
  utimesSync(`${lock}.reclaim`, old, old);

  const release = await acquireMachineLock(lock, "next", () => {});

  expect(JSON.parse(readFileSync(lock, "utf8"))).toEqual({ pid: process.pid, label: "next" });
  release();
});

test("a lock whose content is not a holder record is taken over", async () => {
  const lock = lockPath();
  writeFileSync(lock, "not json");

  const release = await acquireMachineLock(lock, "next", () => {});

  expect(JSON.parse(readFileSync(lock, "utf8"))).toEqual({ pid: process.pid, label: "next" });
  release();
});

test("a lock that exists but cannot be read is reported and left in place", async () => {
  const lock = lockPath();
  mkdirSync(lock);

  const failure = Result.getOrThrow(Result.flip(await acquireResult(lock, "next", () => {})));

  expect(failure).toBeInstanceOf(LockReadError);
  expect(failure).toMatchObject({
    operation: "readHolder",
    reason: "ReadFailed",
    lockPath: lock,
    errorCode: "EISDIR",
  });
  expect(existsSync(lock)).toBe(true);
  expect(existsSync(`${lock}.reclaim`)).toBe(false);
});

test("reclaiming a lock that cannot be read reports it and releases the guard", () => {
  const lock = lockPath();
  mkdirSync(lock);

  const failure = Result.getOrThrow(
    Result.flip(reclaimStaleLock(lock, { pid: process.pid, label: "late" })),
  );

  expect(failure).toBeInstanceOf(LockReadError);
  expect(failure).toMatchObject({ errorCode: "EISDIR" });
  expect(existsSync(lock)).toBe(true);
  expect(existsSync(`${lock}.reclaim`)).toBe(false);
});

test("a lock that cannot be created reports where and why", async () => {
  const lock = path.join(lockPath(), "missing-directory", "test.lock");

  const failure = Result.getOrThrow(Result.flip(await acquireResult(lock, "next", () => {})));

  expect(failure).toBeInstanceOf(LockWriteError);
  expect(failure).toMatchObject({
    operation: "tryLink",
    lockPath: lock,
    errorCode: "ENOENT",
  });
});

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { expect, test } from "vite-plus/test";
import { acquireMachineLock, reclaimStaleLock, type LockHolder } from "./machineLock.ts";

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

  expect(reclaimStaleLock(lock, { pid: process.pid, label: "late" })).toBe(true);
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

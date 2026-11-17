import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { expect, test } from "vite-plus/test";
import { acquireMachineLock, type LockHolder } from "./machineLock.ts";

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

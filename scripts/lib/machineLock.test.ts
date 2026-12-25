import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { layer } from "@effect/vitest";
import { Clock, Deferred, Effect, Exit, Fiber, Scope } from "effect";
import { expect, test } from "vite-plus/test";
import {
  acquireMachineLock as acquireScopedLock,
  reclaimStaleLock,
  LockReadError,
  LockWriteError,
} from "./machineLock.ts";
import type { LockHolder } from "./machineLock.ts";

/** Takes the lock and returns `release`, the effect that gives it up. */
const acquireMachineLock = Effect.fnUntraced(function* (
  file: string,
  label: string,
  onWait: (holder: LockHolder) => void,
) {
  const scope = yield* Scope.make();
  yield* Scope.provide(acquireScopedLock(file, label, onWait), scope);

  return { release: Scope.close(scope, Exit.void) };
});

function lockPath(): string {
  return path.join(mkdtempSync(path.join(tmpdir(), "machine-lock-")), "test.lock");
}

function deadPid(): number {
  const child = spawnSync(process.execPath, ["-e", ""]);

  return child.pid ?? Number.MAX_SAFE_INTEGER;
}

/** Runs `program`, an Effect expression using `lock`, `fs` and `acquireMachineLock`, in its own Node process. */
function runInChild(lock: string, program: string) {
  const script = `
    import { NodeServices } from "@effect/platform-node";
    import { Effect, FileSystem } from "effect";
    import { acquireMachineLock } from "./machineLock.ts";
    const lock = ${JSON.stringify(lock)};
    await Effect.runPromise(
      FileSystem.FileSystem.use((fs) => ${program}).pipe(
        Effect.scoped,
        Effect.provide(NodeServices.layer),
      ),
    );
  `;

  return spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: import.meta.dirname,
    encoding: "utf8",
  });
}

layer(NodeServices.layer, { excludeTestServices: true })((it) => {
  it.effect("a second holder waits until the first releases", () =>
    Effect.gen(function* () {
      const lock = lockPath();
      const { release: releaseFirst } = yield* acquireMachineLock(lock, "first", () => {});
      const waits: LockHolder[] = [];
      const waiting = yield* Deferred.make<void>();
      let acquiredSecond = false;

      const second = yield* acquireMachineLock(lock, "second", (holder) => {
        waits.push(holder);
        Deferred.doneUnsafe(waiting, Effect.void);
      }).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            acquiredSecond = true;
          }),
        ),
        Effect.forkChild,
      );

      yield* Deferred.await(waiting);
      expect(acquiredSecond).toBe(false);
      expect(waits).toEqual([{ pid: process.pid, label: "first" }]);

      yield* releaseFirst;
      const { release: releaseSecond } = yield* Fiber.join(second);
      expect(JSON.parse(readFileSync(lock, "utf8"))).toEqual({ pid: process.pid, label: "second" });
      yield* releaseSecond;
    }),
  );

  it.effect("a lock left by a process that died is taken over without waiting", () =>
    Effect.gen(function* () {
      const lock = lockPath();
      writeFileSync(lock, JSON.stringify({ pid: deadPid(), label: "crashed" }));
      const waits: LockHolder[] = [];

      const { release } = yield* acquireMachineLock(lock, "next", (holder) => waits.push(holder));

      expect(waits).toEqual([]);
      expect(JSON.parse(readFileSync(lock, "utf8"))).toEqual({ pid: process.pid, label: "next" });
      yield* release;
    }),
  );

  it.effect("a reclaim that finds the lock already retaken by a live run leaves it alone", () =>
    Effect.gen(function* () {
      const lock = lockPath();
      const live = { pid: process.pid, label: "retaken" };
      writeFileSync(lock, JSON.stringify(live));

      expect(yield* reclaimStaleLock(lock, { pid: process.pid, label: "late" })).toBe(true);
      expect(JSON.parse(readFileSync(lock, "utf8"))).toEqual(live);
      expect(existsSync(`${lock}.reclaim`)).toBe(false);
    }),
  );

  it.effect("a stale lock is not deleted while another run is reclaiming it", () =>
    Effect.gen(function* () {
      const lock = lockPath();
      writeFileSync(lock, JSON.stringify({ pid: deadPid(), label: "crashed" }));
      writeFileSync(`${lock}.reclaim`, JSON.stringify({ pid: process.pid, label: "reclaimer" }));
      let acquired = false;

      const next = yield* acquireMachineLock(lock, "next", () => {}).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            acquired = true;
          }),
        ),
        Effect.forkChild,
      );

      yield* Effect.sleep("100 millis");
      expect(acquired).toBe(false);
      expect(JSON.parse(readFileSync(lock, "utf8"))).toMatchObject({ label: "crashed" });

      rmSync(`${lock}.reclaim`);
      const { release } = yield* Fiber.join(next);
      yield* release;
    }),
  );

  it.effect("a reclaim guard left by a crash is cleared after 10 seconds", () =>
    Effect.gen(function* () {
      const lock = lockPath();
      writeFileSync(lock, JSON.stringify({ pid: deadPid(), label: "crashed" }));
      writeFileSync(
        `${lock}.reclaim`,
        JSON.stringify({ pid: deadPid(), label: "crashed reclaimer" }),
      );
      const oldSeconds = (yield* Clock.currentTimeMillis) / 1000 - 20;
      utimesSync(`${lock}.reclaim`, oldSeconds, oldSeconds);

      const { release } = yield* acquireMachineLock(lock, "next", () => {});

      expect(JSON.parse(readFileSync(lock, "utf8"))).toEqual({ pid: process.pid, label: "next" });
      yield* release;
    }),
  );

  it.effect("a lock whose content is not a holder record is taken over", () =>
    Effect.gen(function* () {
      const lock = lockPath();
      writeFileSync(lock, "not json");

      const { release } = yield* acquireMachineLock(lock, "next", () => {});

      expect(JSON.parse(readFileSync(lock, "utf8"))).toEqual({ pid: process.pid, label: "next" });
      yield* release;
    }),
  );

  it.effect("a lock that exists but cannot be read is reported and left in place", () =>
    Effect.gen(function* () {
      const lock = lockPath();
      mkdirSync(lock);

      const failure = yield* Effect.flip(Effect.scoped(acquireScopedLock(lock, "next", () => {})));

      expect(failure).toBeInstanceOf(LockReadError);
      expect(failure).toMatchObject({
        operation: "readHolder",
        reason: "ReadFailed",
        lockPath: lock,
        errorCode: "EISDIR",
      });
      expect(existsSync(lock)).toBe(true);
      expect(existsSync(`${lock}.reclaim`)).toBe(false);
    }),
  );

  it.effect("reclaiming a lock that cannot be read reports it and releases the guard", () =>
    Effect.gen(function* () {
      const lock = lockPath();
      mkdirSync(lock);

      const failure = yield* Effect.flip(
        reclaimStaleLock(lock, { pid: process.pid, label: "late" }),
      );

      expect(failure).toBeInstanceOf(LockReadError);
      expect(failure).toMatchObject({ errorCode: "EISDIR" });
      expect(existsSync(lock)).toBe(true);
      expect(existsSync(`${lock}.reclaim`)).toBe(false);
    }),
  );

  it.effect("a lock that cannot be created reports where and why", () =>
    Effect.gen(function* () {
      const lock = path.join(lockPath(), "missing-directory", "test.lock");

      const failure = yield* Effect.flip(Effect.scoped(acquireScopedLock(lock, "next", () => {})));

      expect(failure).toBeInstanceOf(LockWriteError);
      expect(failure).toMatchObject({
        operation: "tryLink",
        lockPath: lock,
        errorCode: "ENOENT",
      });
    }),
  );

  it.effect("interrupting the run that holds the lock releases it", () =>
    Effect.gen(function* () {
      const lock = lockPath();

      const held = yield* Deferred.make<void>();

      const fiber = yield* acquireScopedLock(lock, "interrupted", () => {}).pipe(
        Effect.andThen(Deferred.succeed(held, undefined)),
        Effect.andThen(Effect.never),
        Effect.scoped,
        Effect.forkChild,
      );

      yield* Deferred.await(held);
      expect(existsSync(lock)).toBe(true);
      yield* Fiber.interrupt(fiber);

      expect(readdirSync(path.dirname(lock))).toEqual([]);
    }),
  );

  it.effect("interrupting a run that waits for the lock leaves the holder's lock in place", () =>
    Effect.gen(function* () {
      const lock = lockPath();
      const { release } = yield* acquireMachineLock(lock, "holder", () => {});

      const waiting = yield* Deferred.make<void>();

      const fiber = yield* acquireScopedLock(lock, "waiter", () => {
        Deferred.doneUnsafe(waiting, Effect.void);
      }).pipe(Effect.scoped, Effect.forkChild);

      yield* Deferred.await(waiting);
      yield* Fiber.interrupt(fiber);

      expect(readdirSync(path.dirname(lock))).toEqual(["test.lock"]);
      expect(JSON.parse(readFileSync(lock, "utf8"))).toEqual({ pid: process.pid, label: "holder" });
      yield* release;
    }),
  );

  test("a process that calls process.exit while holding the lock releases it", () => {
    const lock = lockPath();

    const child = runInChild(
      lock,
      `acquireMachineLock(lock, "exiting", () => {}).pipe(
      Effect.andThen(fs.exists(lock)),
      Effect.andThen((held) => Effect.sync(() => process.exit(held ? 130 : 1))),
    )`,
    );

    expect(child).toMatchObject({ status: 130, stderr: "" });
    expect(readdirSync(path.dirname(lock))).toEqual([]);
  });

  test("a process that exits while reclaiming a stale lock leaves no guard to wait for", () => {
    const lock = lockPath();
    writeFileSync(lock, JSON.stringify({ pid: deadPid(), label: "crashed" }));

    const child = runInChild(
      lock,
      `acquireMachineLock(lock, "exiting", () => {}).pipe(
      Effect.provideService(FileSystem.FileSystem, {
        ...fs,
        link: (from, to) =>
          Effect.andThen(fs.link(from, to), Effect.sync(() => process.exit(130))),
      }),
    )`,
    );

    expect(child).toMatchObject({ status: 130, stderr: "" });
    expect(readdirSync(path.dirname(lock))).toEqual(["test.lock"]);
  });
});

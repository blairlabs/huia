import { hostname } from "node:os";
import path from "node:path";
import { BunServices } from "@effect/platform-bun";
import { it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { beforeEach, expect, vi } from "vite-plus/test";
import { recordCommands } from "./commands-test-helper.ts";
import { FileAccessError, ServerLockError } from "./errors.ts";
import { emptyDirectory, filesLayer, tempDirectory, writeFile } from "./files-test-helper.ts";
import type { RunResult } from "./run.ts";

const root = await tempDirectory("huia-lock-");

vi.stubEnv("HUIA_ROOT", root);

/** macOS has no `flock` command. Its `lockf` takes the same kernel lock on a descriptor, so the tests run against real locks there too. */
if (process.platform === "darwin") {
  const bin = await tempDirectory("huia-flock-");

  await writeFile(
    path.join(bin, "flock"),
    '#!/bin/sh\n/usr/bin/lockf -s -t 0 "$2" || exit 1\n',
    0o700,
  );
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
}

const { ServerLock, serverLockLayer, serverLockLayerWithoutDependencies } =
  await import("./server-lock.ts");

const lockFile = path.join(root, "lock");

const services = Layer.merge(BunServices.layer, serverLockLayer);

const acquire = (command: "setup" | "update") =>
  Effect.flatMap(ServerLock, (lock) => lock.acquire(command));

beforeEach(async () => {
  await emptyDirectory(root);
});

/** Starts a second process that takes the lock as `huia setup`. */
const startSetupProcess = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  return yield* spawner.spawn(
    ChildProcess.make(
      process.execPath,
      [path.join(import.meta.dirname, "server-lock-test-helper.ts")],
      { extendEnv: true, stdin: "ignore" },
    ),
  );
});

const outputOf = (stream: ChildProcessSpawner.ChildProcessHandle["stdout"]) =>
  Stream.mkString(Stream.decodeText(stream));

/** Waits until `holder` prints that it has the lock; the test times out if it never does. */
const untilLocked = (holder: ChildProcessSpawner.ChildProcessHandle) =>
  holder.stdout.pipe(
    Stream.decodeText,
    Stream.splitLines,
    Stream.takeUntil((line) => line === "locked"),
    Stream.runCollect,
  );

it.live("a second process is refused until the first is killed with SIGKILL", () =>
  Effect.gen(function* () {
    const first = yield* startSetupProcess;

    expect(yield* untilLocked(first)).toEqual(["locked"]);

    const refused = yield* startSetupProcess;

    const [stderr, exitCode] = yield* Effect.all([outputOf(refused.stderr), refused.exitCode], {
      concurrency: "unbounded",
    });

    expect(exitCode).toBe(1);
    expect(stderr).toContain("already being changed by huia setup.");
    expect(stderr).toContain("then run your command again");
    expect(stderr).toContain(`stop it with sudo docker stop ${hostname()}.`);

    yield* first.kill({ killSignal: "SIGKILL" });

    const next = yield* startSetupProcess;

    expect(yield* untilLocked(next)).toEqual(["locked"]);
  }).pipe(Effect.scoped, Effect.provide(services)),
);

it.live("a refusal names the command that holds the lock, whichever ran before it", () =>
  Effect.gen(function* () {
    yield* Effect.scoped(acquire("setup"));
    yield* acquire("update");

    const refusal = yield* Effect.flip(Effect.scoped(acquire("setup")));

    expect(refusal).toBeInstanceOf(ServerLockError);
    expect(refusal).toMatchObject({ reason: "HeldByAnotherCommand" });
    expect(refusal.message).toContain("already being changed by huia update.");
    expect(refusal.message).not.toContain("docker stop");
  }).pipe(Effect.scoped, Effect.provide(services)),
);

it.live("the lock file stays the same file after the lock is released", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    yield* Effect.scoped(acquire("setup"));
    const before = yield* fs.stat(lockFile);
    yield* Effect.scoped(acquire("update"));
    const after = yield* fs.stat(lockFile);

    expect(after.ino).toEqual(before.ino);
    expect(after.mode & 0o777).toBe(0o600);
  }).pipe(Effect.provide(services)),
);

const lockingWith = (result: Partial<RunResult>) =>
  serverLockLayerWithoutDependencies.pipe(
    Layer.provide(Layer.merge(filesLayer, recordCommands(() => result).layer)),
  );

it.live.each([
  { build: "BusyBox", result: { code: 1, stderr: "flock: Bad file descriptor\n" } },
  { build: "util-linux", result: { code: 65, stderr: "flock: 0: Bad file descriptor\n" } },
])("an error from $build flock is not reported as another command", ({ result }) =>
  Effect.gen(function* () {
    const failure = yield* Effect.flip(Effect.scoped(acquire("update")));

    expect(failure).toBeInstanceOf(ServerLockError);
    expect(failure).toMatchObject({ reason: "LockFailed" });
    expect(failure.message).toContain(`exit ${result.code}`);
  }).pipe(Effect.provide(lockingWith(result))),
);

it.live("a lock file that cannot be written names the file", () =>
  Effect.gen(function* () {
    yield* Effect.promise(() => emptyDirectory(lockFile));

    const failure = yield* Effect.flip(Effect.scoped(acquire("update")));

    expect(failure).toBeInstanceOf(FileAccessError);
    expect(failure).toMatchObject({ file: lockFile });
  }).pipe(Effect.provide(services)),
);

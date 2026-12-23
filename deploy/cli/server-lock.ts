/// <reference types="node" />
import { closeSync, openSync } from "node:fs";
import { hostname } from "node:os";
import { BunServices } from "@effect/platform-bun";
import { Context, Effect, FileSystem, Layer } from "effect";
import type { Scope } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { ServerLockError, failFileAccess } from "./errors.ts";
import type { CommandSpawnError, FileAccessError } from "./errors.ts";
import { LOCK_FILE } from "./paths.ts";
import { run } from "./run.ts";

/** The lock on `HUIA_ROOT` that lets only one `huia` command change this server at a time. */
export interface IServerLock {
  /**
   * Takes the lock for `command` until the scope closes, without waiting for another command to finish.
   *
   * The kernel releases the lock when this process ends for any reason, so a killed command never leaves the server locked.
   *
   * @returns Nothing once the lock is held, `ServerLockError` when another command holds it or it cannot be taken, `CommandSpawnError` when `flock` cannot start, or `FileAccessError` when `LOCK_FILE` cannot be read or written.
   */
  readonly acquire: (
    command: ServerLockError["command"],
  ) => Effect.Effect<void, ServerLockError | CommandSpawnError | FileAccessError, Scope.Scope>;
}

/** Effect service for the lock on `HUIA_ROOT`. */
export class ServerLock extends Context.Service<ServerLock, IServerLock>()("huia/ServerLock") {}

/**
 * Describes the holder that `LOCK_FILE` names as `<command> <container ID>`. Docker gives a container its ID as its host name.
 *
 * Only `setup` waits for answers, so only `setup` can be left waiting without a terminal. `update` finishes by itself, and stopping it could leave the backend ahead of the app.
 */
function heldMessage(holder: string): string {
  const [command, container] = holder.split(" ");
  const running = command ? `huia ${command}` : "another huia command";
  const message = `This server is already being changed by ${running}. Wait for it to finish, then run your command again.`;

  return command === "setup" && container
    ? `${message} If its terminal is gone, stop it with sudo docker stop ${container}.`
    : message;
}

/**
 * Builds the `ServerLock` service, which locks `LOCK_FILE` with the `flock` command.
 *
 * `flock` locks the open file it gets as stdin. This process has the same open file, so it holds the lock after `flock` exits. `LOCK_FILE` is never deleted, because two commands could then lock different files with the same name.
 */
export const makeServerLock = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  /** `FileSystem` does not expose descriptors, so it creates the file and reports why it cannot, and `node:fs` then opens it. */
  const openLockFile = fs.writeFileString(LOCK_FILE, "", { flag: "a", mode: 0o600 }).pipe(
    Effect.catchTag("PlatformError", failFileAccess("writeFile", LOCK_FILE)),
    Effect.andThen(
      Effect.acquireRelease(
        Effect.sync(() => openSync(LOCK_FILE, "r+")),
        (fd) => Effect.sync(() => closeSync(fd)),
      ),
    ),
  );

  return ServerLock.of({
    acquire: Effect.fn("ServerLock.acquire")(function* (command) {
      const stdinFd = yield* openLockFile;

      const { code, stderr } = yield* run("flock", ["-n", "0"], { stdinFd }).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      );

      if (code === 0) {
        return yield* fs
          .writeFileString(LOCK_FILE, `${command} ${hostname()}`)
          .pipe(Effect.catchTag("PlatformError", failFileAccess("writeFile", LOCK_FILE)));
      }

      /** BusyBox exits 1 for every failure, and prints nothing only when the lock is held. */
      if (code !== 1 || stderr !== "") {
        return yield* new ServerLockError({
          operation: "acquire",
          reason: "LockFailed",
          command,
          message: `Could not lock ${LOCK_FILE} because flock failed (exit ${code}). Read the output above, fix the cause, then run the command again.`,
        });
      }

      const holder = yield* fs
        .readFileString(LOCK_FILE)
        .pipe(Effect.catchTag("PlatformError", failFileAccess("readFile", LOCK_FILE)));

      return yield* new ServerLockError({
        operation: "acquire",
        reason: "HeldByAnotherCommand",
        command,
        message: heldMessage(holder),
      });
    }),
  });
});

/** `ServerLock` Layer built by `makeServerLock`; it needs a `FileSystem` and a `ChildProcessSpawner`. */
export const serverLockLayerWithoutDependencies = Layer.effect(ServerLock, makeServerLock);

/** Production `ServerLock` Layer that spawns `flock` with Bun. */
export const serverLockLayer = serverLockLayerWithoutDependencies.pipe(
  Layer.provide(BunServices.layer),
);

/** `ServerLock` Layer for a server where no other command is running. */
export const serverLockTestLayer = Layer.succeed(ServerLock, { acquire: () => Effect.void });

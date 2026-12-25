/// <reference types="node" />
import { BunRuntime, BunServices } from "@effect/platform-bun";
import { Console, Effect, Layer } from "effect";
import { ServerLock, serverLockLayer } from "./server-lock.ts";

/** Entry point of a separate process that takes the lock on `HUIA_ROOT` as `huia setup`, prints `locked` and holds it until it is killed. */
const holdServerLock = Effect.gen(function* () {
  yield* (yield* ServerLock).acquire("setup");
  yield* Console.log("locked");

  return yield* Effect.never;
}).pipe(Effect.scoped);

BunRuntime.runMain(
  holdServerLock.pipe(Effect.provide(Layer.merge(BunServices.layer, serverLockLayer))),
);

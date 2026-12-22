/// <reference types="node" />
import { createServer } from "node:http";
import { NodeHttpServer } from "@effect/platform-node";
import { Console, Data, Effect } from "effect";
import type { Layer } from "effect";
import { FindMyWay, HttpRouter, HttpServer } from "effect/http";
import { errnoCode } from "./errno.ts";
import { LOOPBACK_HOST, loopbackUrl } from "./urls.ts";

/** Failure returned when an emulator cannot listen on its port. */
export class EmulatorListenError extends Data.TaggedError("EmulatorListenError")<{
  readonly operation: "listen";
  readonly reason: "ListenFailed";
  readonly origin: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Builds the router for an emulator's `routes`. Only exact paths match, and a path parameter can be any length. */
export const emulatorRouter = <A, E, R>(routes: Layer.Layer<A, E, R>) =>
  HttpRouter.toHttpEffect(routes).pipe(
    Effect.provideService(HttpRouter.RouterConfig, {
      ...FindMyWay.strictConfig,
      maxParamLength: Number.POSITIVE_INFINITY,
    }),
  );

/**
 * Runs `serve` on a server listening on the loopback `port` until the scope closes.
 *
 * `label` and `detail` surround the address in the "listening on" line; `subject` starts the failure's message. Shutdown closes open connections, because the server would otherwise wait for its clients to do so.
 *
 * @returns Nothing once the server is listening, or `EmulatorListenError` when the port cannot be used.
 */
export const serveEmulator = Effect.fnUntraced(function* <E, R>(
  options: { port: number; label: string; detail?: string; subject: string },
  serve: Effect.Effect<void, E, R>,
) {
  const { port, label, detail = "", subject } = options;
  const origin = loopbackUrl(port);
  const server = createServer();

  const httpServer = yield* NodeHttpServer.make(() => server, { port, host: LOOPBACK_HOST }).pipe(
    Effect.catchTag("ServeError", ({ cause }) =>
      Effect.fail(
        new EmulatorListenError({
          operation: "listen",
          reason: "ListenFailed",
          origin,
          message: `${subject} could not listen on ${origin} (${errnoCode(cause) ?? "unknown error"}). Stop whatever is using the port and retry.`,
          cause,
        }),
      ),
    ),
  );

  yield* serve.pipe(Effect.provideService(HttpServer.HttpServer, httpServer));
  yield* Effect.addFinalizer(() => Effect.sync(() => server.closeAllConnections()));
  yield* Console.log(`${label} listening on ${origin}${detail}`);
});

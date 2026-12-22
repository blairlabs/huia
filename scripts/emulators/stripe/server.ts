/// <reference types="node" />
import { createServer } from "node:http";
import { NodeHttpServer } from "@effect/platform-node";
import { Config, Console, Data, Effect, Schedule } from "effect";
import { exitWith, runScript } from "../../lib/cli.ts";
import { errnoCode } from "../../lib/errno.ts";
import { LOOPBACK_HOST, loopbackUrl } from "../../lib/urls.ts";
import { serveStripeEmulator } from "./app.ts";
import { expireDueSessions } from "./checkout.ts";
import { STRIPE_EMULATOR_PORT_ENV } from "./config.ts";
import { checkoutWebhooksLayer } from "./webhooks.ts";

class StripeEmulatorStartupError extends Data.TaggedError("StripeEmulatorStartupError")<{
  readonly operation: "readPort" | "listen";
  readonly reason: "InvalidPort" | "ListenFailed";
  readonly message: string;
  readonly cause: unknown;
}> {}

const readPort = Config.Port(STRIPE_EMULATOR_PORT_ENV).pipe(
  Effect.catchTag("ConfigError", (cause) =>
    Effect.fail(
      new StripeEmulatorStartupError({
        operation: "readPort",
        reason: "InvalidPort",
        message: `Set ${STRIPE_EMULATOR_PORT_ENV} to the port to listen on.`,
        cause,
      }),
    ),
  ),
);

/**
 * Serves the emulator on `port` until interrupted, expiring due Checkout Sessions every 15 seconds.
 *
 * Shutdown closes open connections, because the server would otherwise wait for its clients to do so.
 */
const serve = Effect.fnUntraced(function* (port: number) {
  const origin = loopbackUrl(port);
  const server = createServer();

  yield* Effect.gen(function* () {
    yield* serveStripeEmulator(origin);
    yield* Effect.addFinalizer(() => Effect.sync(() => server.closeAllConnections()));
    yield* Console.log(`Stripe emulator listening on ${origin}`);
    yield* Effect.schedule(expireDueSessions(), Schedule.spaced("15 seconds"));
  }).pipe(
    Effect.scoped,
    Effect.provide(NodeHttpServer.layerServer(() => server, { port, host: LOOPBACK_HOST })),
    Effect.catchTag("ServeError", ({ cause }) =>
      Effect.fail(
        new StripeEmulatorStartupError({
          operation: "listen",
          reason: "ListenFailed",
          message: `The Stripe emulator could not listen on ${origin} (${errnoCode(cause) ?? "unknown error"}). Stop whatever is using the port and retry.`,
          cause,
        }),
      ),
    ),
  );
});

runScript(
  Effect.flatMap(readPort, serve).pipe(
    Effect.provide(checkoutWebhooksLayer),
    Effect.catchTag("StripeEmulatorStartupError", exitWith(1)),
  ),
);

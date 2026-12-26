import { Config, Effect, FiberSet, Schedule } from "effect";
import { exitWith, runScript } from "../../lib/cli.ts";
import { serveEmulator } from "../../lib/emulatorServer.ts";
import { loopbackUrl } from "../../lib/urls.ts";
import { serveStripeEmulator } from "./app.ts";
import { expireDueSessions } from "./checkout.ts";
import { STRIPE_EMULATOR_PORT_ENV } from "./config.ts";
import { checkoutWebhooksLayer } from "./webhooks.ts";

/** Starts a sweep for due Checkout Sessions every 15 seconds without waiting for earlier ones, whose webhooks may be slow. A defect in any sweep stops it. */
const sweepDueSessions = Effect.gen(function* () {
  const sweeps = yield* FiberSet.make<void, never>();

  yield* Effect.raceFirst(
    FiberSet.join(sweeps),
    Effect.schedule(FiberSet.run(sweeps, expireDueSessions()), Schedule.spaced("15 seconds")),
  );
});

/** Serves the emulator until interrupted, expiring due Checkout Sessions. */
const stripeEmulator = Effect.gen(function* () {
  const port = yield* Config.Port(STRIPE_EMULATOR_PORT_ENV);

  yield* serveEmulator(
    { port, label: "Stripe emulator", subject: "The Stripe emulator" },
    serveStripeEmulator(loopbackUrl(port)),
  );
  yield* sweepDueSessions;
});

runScript(
  stripeEmulator.pipe(
    Effect.scoped,
    Effect.provide(checkoutWebhooksLayer),
    Effect.catchTags({
      ConfigError: () =>
        exitWith(1)({ message: `Set ${STRIPE_EMULATOR_PORT_ENV} to the port to listen on.` }),
      EmulatorListenError: exitWith(1),
    }),
  ),
);

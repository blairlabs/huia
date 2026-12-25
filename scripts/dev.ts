/// <reference types="node" />
import { Config, Data, Effect, Layer, Option, Schedule } from "effect";
import { Command } from "effect/cli";
import { FetchHttpClient, HttpClient } from "effect/http";
import { exitWith, exitWithRecordedCode, runCommandLine, runScript } from "./lib/cli.ts";
import { configErrorMessage } from "./lib/configError.ts";
import { CONVEX_BIN, ROOT, convexProcessEnv, readConvexTarget } from "./lib/convex.ts";
import type { ConvexTarget } from "./lib/convex.ts";
import { ConvexCli, convexCliLayer, ensureLocalDeployment } from "./lib/convexCli.ts";
import { appService, emulatorServices, mergeEnv } from "./lib/devServices.ts";
import type { DevService } from "./lib/devServices.ts";
import { allocatePorts } from "./lib/ports.ts";
import { acquireProcessGroup } from "./lib/processes.ts";

class DevConfigError extends Data.TaggedError("DevConfigError")<{
  readonly operation: "readAppUrl";
  readonly reason: "InvalidUrl";
  readonly message: string;
  readonly cause: unknown;
}> {}

const readAppUrl = Config.option(Config.URL("VITE_APP_URL")).pipe(
  Effect.catchTag("ConfigError", (cause) =>
    Effect.fail(
      new DevConfigError({
        operation: "readAppUrl",
        reason: "InvalidUrl",
        message: configErrorMessage(cause),
        cause,
      }),
    ),
  ),
);

/** Polls `url` until it answers with any HTTP response, and returns whether it did within two minutes. */
const waitUntilReady = (url: string) =>
  HttpClient.get(url).pipe(
    Effect.as(true),
    Effect.timeout("2 seconds"),
    Effect.retry(Schedule.spaced("250 millis")),
    Effect.timeout("2 minutes"),
    Effect.catchTags({
      TimeoutError: () => Effect.succeed(false),
      HttpClientError: () => Effect.succeed(false),
    }),
  );

/**
 * Creates the local backend when needed, allocates ports, syncs Convex env and runs each service's `prepare` step.
 *
 * @returns The allocated ports, the Vite env and the changed Convex env names, or the first setup failure.
 */
const prepareDev = Effect.fnUntraced(function* (
  target: ConvexTarget,
  services: readonly DevService[],
) {
  yield* ensureLocalDeployment(target);
  const ports = yield* allocatePorts(services);
  let changed: string[] = [];

  if (target.kind === "local") {
    const convex = yield* ConvexCli;
    changed = yield* convex.syncEnv(
      target,
      mergeEnv(services, (service) => service.convexEnv?.(ports)),
    );
  }

  for (const service of services) {
    if (service.prepare) yield* service.prepare(target);
  }

  const viteEnv =
    target.kind === "local" ? mergeEnv(services, (service) => service.viteEnv?.(ports)) : {};

  return { ports, viteEnv, changed };
});

const runServices = Effect.fnUntraced(function* () {
  const target = yield* readConvexTarget();
  const isLocal = target.kind === "local";
  const configuredAppUrl = isLocal ? Option.none() : yield* readAppUrl;
  const services = isLocal ? [appService, ...emulatorServices] : [appService];
  const { ports, viteEnv, changed } = yield* prepareDev(target, services);

  const group = yield* acquireProcessGroup();
  yield* group.log(
    "dev",
    isLocal ? "local Convex backend" : `Convex deployment ${target.deployment}`,
  );

  if (changed.length > 0) yield* group.log("dev", `set Convex env: ${changed.join(", ")}`);

  if (Option.isSome(configuredAppUrl) && configuredAppUrl.value.port !== String(ports.app)) {
    yield* group.log(
      "dev",
      `warning: the app is on port ${ports.app} but VITE_APP_URL is ${configuredAppUrl.value.href}; ` +
        "sign-in redirects will fail until that port is free.",
    );
  }

  const startServices = Effect.gen(function* () {
    yield* group.start({
      name: "convex",
      command: CONVEX_BIN,
      args: ["dev"],
      env: convexProcessEnv(target),
      cwd: ROOT,
    });

    for (const service of services) {
      const { command, args, env } = service.process(ports);
      yield* group.start({
        name: service.name,
        command,
        args,
        env: { ...process.env, ...env, ...(service === appService ? viteEnv : null) },
        cwd: ROOT,
      });
    }

    yield* Effect.forEach(
      services,
      Effect.fnUntraced(function* (service) {
        const url = service.readyUrl(ports);
        const ready = yield* waitUntilReady(url);
        yield* group.log(service.name, ready ? `ready at ${url}` : `not answering at ${url} yet`);
      }),
      { concurrency: "unbounded", discard: true },
    );

    const links = services
      .flatMap((service) => service.links?.(ports) ?? [])
      .filter((link) => isLocal || !link.localOnly);

    const labelWidth = Math.max(0, ...links.map((link) => link.label.length));

    for (const link of links) {
      yield* group.log("dev", `${link.label.padEnd(labelWidth)}  ${link.url}`);
    }
  });

  yield* Effect.raceFirst(group.stopped, Effect.andThen(startServices, Effect.never));
}, Effect.scoped);

const dev = Command.make("dev", {}, () => runServices()).pipe(
  Command.withDescription("Run the app, Convex and the local emulators together."),
);

runScript(
  runCommandLine(dev).pipe(
    Effect.provide(Layer.merge(convexCliLayer, FetchHttpClient.layer)),
    Effect.catchTags({
      DevConfigError: exitWith(1),
      ConvexLocalConfigError: exitWith(1),
      ConvexCommandError: exitWith(1),
      PortProbeError: exitWith(1),
      PortRangeExhaustedError: exitWith(1),
      PortStateError: exitWith(1),
      LocalAuthSeedError: exitWith(1),
    }),
  ),
  { teardown: exitWithRecordedCode },
);

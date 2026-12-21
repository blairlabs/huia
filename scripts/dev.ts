/// <reference types="node" />
import { setTimeout as sleep } from "node:timers/promises";
import { Effect, Result } from "effect";
import { exitOnError } from "./lib/cli.ts";
import { CONVEX_BIN, ROOT, convexProcessEnv, readConvexTarget } from "./lib/convex.ts";
import type { ConvexLocalConfigError, ConvexTarget } from "./lib/convex.ts";
import { ConvexCli, convexCliLayer, ensureLocalDeployment } from "./lib/convexCli.ts";
import type { ConvexCommandError } from "./lib/convexCli.ts";
import { appService, emulatorServices, mergeEnv } from "./lib/devServices.ts";
import type { DevService } from "./lib/devServices.ts";
import type { LocalAuthSeedError } from "./lib/localAuth.ts";
import { allocatePorts } from "./lib/ports.ts";
import type {
  PortProbeError,
  PortRangeExhaustedError,
  PortStateError,
  Ports,
} from "./lib/ports.ts";
import { ProcessGroup } from "./lib/processes.ts";
import { runScriptEffect } from "./lib/runScriptEffect.ts";

const READY_TIMEOUT_MS = 120_000;

async function waitUntilReady(url: string): Promise<boolean> {
  const deadline = Date.now() + READY_TIMEOUT_MS;

  while (Date.now() < deadline) {
    try {
      await fetch(url, { signal: AbortSignal.timeout(2000) });

      return true;
    } catch {
      await sleep(250);
    }
  }

  return false;
}

type DevSetup = { ports: Ports; viteEnv: Record<string, string>; changed: string[] };

type DevSetupError =
  | ConvexLocalConfigError
  | ConvexCommandError
  | PortProbeError
  | PortRangeExhaustedError
  | PortStateError
  | LocalAuthSeedError;

/**
 * Create the local backend when needed, allocate ports, sync Convex env and run each service's `prepare` step.
 *
 * @returns The allocated ports, the Vite env and the changed Convex env names, or the first setup failure.
 */
async function prepareDev(
  target: ConvexTarget,
  services: readonly DevService[],
): Promise<Result.Result<DevSetup, DevSetupError>> {
  const isLocal = target.kind === "local";

  const ensured = await runScriptEffect(
    ensureLocalDeployment(target).pipe(Effect.provide(convexCliLayer)),
  );

  if (Result.isFailure(ensured)) return Result.fail(ensured.failure);
  const ports = await runScriptEffect(allocatePorts(services));

  if (Result.isFailure(ports)) return Result.fail(ports.failure);
  let changed: string[] = [];

  if (isLocal) {
    const convexEnv = mergeEnv(services, (s) => s.convexEnv?.(ports.success));

    const synced = await runScriptEffect(
      Effect.flatMap(ConvexCli, (convex) => convex.syncEnv(target, convexEnv)).pipe(
        Effect.provide(convexCliLayer),
      ),
    );

    if (Result.isFailure(synced)) return Result.fail(synced.failure);
    changed = synced.success;
  }

  for (const service of services) {
    if (!service.prepare) continue;

    const prepared = await runScriptEffect(
      service.prepare(target).pipe(Effect.provide(convexCliLayer)),
    );

    if (Result.isFailure(prepared)) return Result.fail(prepared.failure);
  }

  const viteEnv = isLocal ? mergeEnv(services, (s) => s.viteEnv?.(ports.success)) : {};

  return Result.succeed({ ports: ports.success, viteEnv, changed });
}

async function main() {
  const target = Result.getOrThrow(await runScriptEffect(readConvexTarget()));
  const isLocal = target.kind === "local";
  const services = isLocal ? [appService, ...emulatorServices] : [appService];
  const setup = await prepareDev(target, services);

  if (Result.isFailure(setup)) return exitOnError(setup.failure);
  const { ports, viteEnv, changed } = setup.success;

  const group = new ProcessGroup();
  group.log("dev", isLocal ? "local Convex backend" : `Convex deployment ${target.deployment}`);

  if (changed.length > 0) group.log("dev", `set Convex env: ${changed.join(", ")}`);

  const configuredAppUrl = !isLocal && process.env.VITE_APP_URL;

  if (configuredAppUrl && new URL(configuredAppUrl).port !== String(ports.app)) {
    group.log(
      "dev",
      `warning: the app is on port ${ports.app} but VITE_APP_URL is ${configuredAppUrl}; ` +
        "sign-in redirects will fail until that port is free.",
    );
  }

  const beforeBackend = services.filter((service) => service.afterReady !== undefined);
  const withBackend = services.filter((service) => service.afterReady === undefined);

  const start = (service: (typeof services)[number]) => {
    const { command, args, env } = service.process(ports);
    const isApp = service === appService;
    group.start({
      name: service.name,
      command,
      args,
      env: isApp ? { ...process.env, ...env, ...viteEnv } : { ...process.env, ...env },
      cwd: ROOT,
    });
  };

  for (const service of beforeBackend) start(service);

  for (const service of beforeBackend) {
    const url = service.readyUrl(ports);

    if (await waitUntilReady(url)) {
      group.log(service.name, `ready at ${url}`);
      await service.afterReady?.(ports);
    } else {
      group.log(service.name, `not answering at ${url} yet`);
    }
  }

  group.start({
    name: "convex",
    command: CONVEX_BIN,
    args: ["dev"],
    env: convexProcessEnv(target),
    cwd: ROOT,
  });

  for (const service of withBackend) start(service);

  await Promise.all(
    withBackend.map(async (service) => {
      const url = service.readyUrl(ports);

      if (await waitUntilReady(url)) group.log(service.name, `ready at ${url}`);
      else group.log(service.name, `not answering at ${url} yet`);
    }),
  );

  const links = services
    .flatMap((service) => service.links?.(ports) ?? [])
    .filter((link) => isLocal || !link.localOnly);

  const labelWidth = Math.max(0, ...links.map((link) => link.label.length));

  for (const link of links) group.log("dev", `${link.label.padEnd(labelWidth)}  ${link.url}`);
}

main().catch(exitOnError);

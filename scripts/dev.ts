/// <reference types="node" />
import { setTimeout as sleep } from "node:timers/promises";
import { Result } from "effect";
import { exitOnError } from "./lib/cli.ts";
import {
  CONVEX_BIN,
  ROOT,
  convexProcessEnv,
  ensureLocalDeployment,
  readConvexTarget,
  syncConvexEnv,
} from "./lib/convex.ts";
import { appService, emulatorServices, mergeEnv } from "./lib/devServices.ts";
import { allocatePorts, type Ports } from "./lib/ports.ts";
import { ProcessGroup } from "./lib/processes.ts";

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

async function main() {
  const target = readConvexTarget();
  const isLocal = target.kind === "local";
  const services = isLocal ? [appService, ...emulatorServices] : [appService];

  Result.getOrThrow(await ensureLocalDeployment(target));
  const ports: Ports = Result.getOrThrow(await allocatePorts(services));

  const viteEnv = isLocal ? mergeEnv(services, (s) => s.viteEnv?.(ports)) : {};

  const changed = isLocal
    ? Result.getOrThrow(
        await syncConvexEnv(
          target,
          mergeEnv(services, (s) => s.convexEnv?.(ports)),
        ),
      )
    : [];

  for (const service of services) {
    const prepared = await service.prepare?.(target);

    if (prepared !== undefined) Result.getOrThrow(prepared);
  }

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

/// <reference types="node" />
import path from "node:path";
import type { Effect, FileSystem } from "effect";
import { ROOT } from "./convex.ts";
import type { ConvexTarget } from "./convex.ts";
import type { ConvexCli } from "./convexCli.ts";
import { portOf } from "./ports.ts";
import type { Ports } from "./ports.ts";
import { localAuthService } from "./localAuth.ts";
import type { LocalAuthSeedError } from "./localAuth.ts";
import { stripeEmulatorService } from "./stripeEmulator.ts";
import { localUrl } from "./urls.ts";

/** Managed local development service definition for the dev runner. */
export type DevService = {
  name: string;
  preferredPort: number;
  prepare?(
    target: ConvexTarget,
  ): Effect.Effect<void, LocalAuthSeedError, ConvexCli | FileSystem.FileSystem>;
  process(ports: Ports): { command: string; args: string[]; env?: Record<string, string> };
  readyUrl(ports: Ports): string;
  viteEnv?(ports: Ports): Record<string, string>;
  convexEnv?(ports: Ports): Record<string, string>;
  emulatorEnv?: {
    vite?: Record<string, string | true>;
    convex?: Record<string, string | true>;
  };
  links?(ports: Ports): DevLink[];
};

/** Link displayed by the dev runner for a running service; `localOnly` links are shown only for local targets. */
export type DevLink = {
  label: string;
  url: string;
  localOnly?: boolean;
};

function appUrl(ports: Ports): string {
  return localUrl(portOf(ports, "app"));
}

/** Dev service definition for the Huia Vite/Nitro app server and its dev mailbox link. */
export const appService: DevService = {
  name: "app",
  preferredPort: 3000,
  process: (ports) => ({
    command: path.join(ROOT, "node_modules/.bin/vp"),
    args: ["dev", "--port", String(portOf(ports, "app")), "--strictPort"],
  }),
  readyUrl: appUrl,
  viteEnv: (ports) => ({ VITE_APP_URL: appUrl(ports) }),
  convexEnv: (ports) => ({ APP_URL: appUrl(ports) }),
  links: (ports) => [
    { label: "App", url: appUrl(ports) },
    { label: "Mailbox", url: `${appUrl(ports)}/dev/mailbox`, localOnly: true },
  ],
};

/** Local emulator services started alongside the app in development. */
export const emulatorServices: readonly DevService[] = [localAuthService, stripeEmulatorService];

/** Merge per-service environment maps picked from `services`, with later services overriding earlier keys. */
export function mergeEnv(
  services: readonly DevService[],
  pick: (service: DevService) => Record<string, string> | undefined,
): Record<string, string> {
  return Object.fromEntries(services.flatMap((service) => Object.entries(pick(service) ?? {})));
}

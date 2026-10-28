/// <reference types="node" />
import path from "node:path";
import { ROOT, type ConvexTarget } from "./convex.ts";
import type { Ports } from "./ports.ts";
import { stripeEmulatorService } from "./stripeEmulator.ts";
import { localUrl } from "./urls.ts";
import { workosEmulatorService } from "./workosEmulator.ts";

/**
 * A process `pnpm dev` runs next to `convex dev`. The launcher gives each
 * service a free port (persisted per checkout), starts it, and waits for
 * `readyUrl` to answer. Before anything starts, it collects every service's
 * `viteEnv` into the Vite process environment and pushes every `convexEnv` to
 * the local Convex deployment, so a service only describes itself here.
 */
export type DevService = {
  /** Log prefix and key in the port state file. */
  name: string;
  preferredPort: number;
  /** One-off setup before any process starts, such as writing an emulator seed. */
  prepare?(target: ConvexTarget): Promise<void>;
  /** The process to run. `ports` holds every service's port by name. */
  process(ports: Ports): { command: string; args: string[]; env?: Record<string, string> };
  /** Polled until it returns any HTTP response. */
  readyUrl(ports: Ports): string;
  /**
   * Runs after `readyUrl` answers and before `convex dev` starts, so the
   * service can use the local backend without sharing its port.
   */
  afterReady?(ports: Ports): Promise<void>;
  /** Variables for the Vite dev server (client `VITE_*` and SSR). */
  viteEnv?(ports: Ports): Record<string, string>;
  /** Variables set on the local Convex deployment. */
  convexEnv?(ports: Ports): Record<string, string>;
  /**
   * Values only a local emulator produces, for `pnpm dev:real` to refuse in
   * Infisical. `true` means any value of that variable is emulator-only.
   */
  emulatorEnv?: {
    vite?: Record<string, string | true>;
    convex?: Record<string, string | true>;
  };
  /** URLs printed once every service is ready. */
  links?(ports: Ports): DevLink[];
};

export type DevLink = {
  label: string;
  url: string;
  /** Only printed against a local Convex backend. */
  localOnly?: boolean;
};

/** The TanStack Start app. Runs against cloud deployments too. */
export const appService: DevService = {
  name: "app",
  preferredPort: 3000,
  process: (ports) => ({
    command: path.join(ROOT, "node_modules/.bin/vite"),
    args: ["dev", "--port", String(ports.app), "--strictPort"],
  }),
  readyUrl: (ports) => localUrl(ports.app),
  viteEnv: (ports) => ({ VITE_APP_URL: localUrl(ports.app) }),
  convexEnv: (ports) => ({ APP_URL: localUrl(ports.app) }),
  links: (ports) => [
    { label: "App", url: localUrl(ports.app) },
    // Email captured by the dev outbox (convex/devOutbox.ts).
    { label: "Mailbox", url: `${localUrl(ports.app)}/dev/mailbox`, localOnly: true },
  ],
};

/**
 * Stand-ins for external services, started only against a local Convex
 * backend. Add an entry here to plug in an emulator.
 */
export const emulatorServices: readonly DevService[] = [
  workosEmulatorService,
  stripeEmulatorService,
];

/** One service field's variables from every service, merged. */
export function mergeEnv(
  services: readonly DevService[],
  pick: (service: DevService) => Record<string, string> | undefined,
): Record<string, string> {
  return Object.assign({}, ...services.map(pick));
}

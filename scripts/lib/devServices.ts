/// <reference types="node" />
import path from "node:path";
import {
  STRIPE_EMULATOR_ACCOUNTS_WEBHOOK_SECRET,
  STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET,
  STRIPE_EMULATOR_PORT_ENV,
  STRIPE_EMULATOR_SECRET_KEY,
  STRIPE_EMULATOR_SERVICE,
} from "../emulators/stripe/config.ts";
import { ROOT } from "./convex.ts";
import type { Ports } from "./ports.ts";
import { workosEmulatorService } from "./workosEmulator.ts";

/**
 * A process `pnpm dev` runs next to `convex dev`. The launcher gives each
 * service a free port (persisted per checkout), starts it, and waits for
 * `readyUrl` to answer. Before anything starts, it collects every service's
 * `viteEnv` into the Vite process environment and pushes every `convexEnv`
 * to the local Convex deployment, so a service only describes itself here.
 */
export type DevService = {
  /** Log prefix and key in the port state file. */
  name: string;
  preferredPort: number;
  /** The process to run. `ports` holds every service's port by name. */
  process(ports: Ports): { command: string; args: string[]; env?: Record<string, string> };
  /** Polled until it returns any HTTP response. */
  readyUrl(ports: Ports): string;
  /** Variables for the Vite dev server (client `VITE_*` and SSR). */
  viteEnv?(ports: Ports): Record<string, string>;
  /** Variables set on the local Convex deployment. */
  convexEnv?(ports: Ports): Record<string, string>;
  /** URLs printed once every service is ready. */
  links?(ports: Ports): DevLink[];
};

export type DevLink = {
  label: string;
  url: string;
  /** Only printed against a local Convex backend. */
  localOnly?: boolean;
};

const localUrl = (port: number) => `http://localhost:${port}`;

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
  // Checkout and Connect onboarding. See scripts/emulators/stripe/server.ts.
  {
    name: STRIPE_EMULATOR_SERVICE,
    preferredPort: 4200,
    process: (ports) => ({
      command: process.execPath,
      args: [path.join(ROOT, "scripts/emulators/stripe/server.ts")],
      env: { [STRIPE_EMULATOR_PORT_ENV]: String(ports[STRIPE_EMULATOR_SERVICE]) },
    }),
    readyUrl: (ports) => `http://127.0.0.1:${ports[STRIPE_EMULATOR_SERVICE]}/`,
    convexEnv: (ports) => ({
      STRIPE_SECRET_KEY: STRIPE_EMULATOR_SECRET_KEY,
      STRIPE_WEBHOOK_SECRET: STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET,
      STRIPE_ACCOUNT_WEBHOOK_SECRET: STRIPE_EMULATOR_ACCOUNTS_WEBHOOK_SECRET,
      STRIPE_API_BASE_URL: `http://127.0.0.1:${ports[STRIPE_EMULATOR_SERVICE]}`,
    }),
  },
];

/** One service field's variables from every service, merged. */
export function mergeEnv(
  services: readonly DevService[],
  pick: (service: DevService) => Record<string, string> | undefined,
): Record<string, string> {
  return Object.assign({}, ...services.map(pick));
}

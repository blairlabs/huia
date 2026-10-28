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
import type { DevService } from "./devServices.ts";
import { loopbackUrl } from "./urls.ts";

/**
 * The local Stripe stand-in (scripts/emulators/stripe). Checkout and Connect
 * onboarding pages, with signed webhooks, against the real `stripe` SDK.
 */
export const stripeEmulatorService: DevService = {
  name: STRIPE_EMULATOR_SERVICE,
  preferredPort: 4200,
  process: (ports) => ({
    command: process.execPath,
    args: [path.join(ROOT, "scripts/emulators/stripe/server.ts")],
    env: { [STRIPE_EMULATOR_PORT_ENV]: String(ports[STRIPE_EMULATOR_SERVICE]) },
  }),
  readyUrl: (ports) => `${loopbackUrl(ports[STRIPE_EMULATOR_SERVICE])}/`,
  convexEnv: (ports) => ({
    STRIPE_SECRET_KEY: STRIPE_EMULATOR_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET,
    STRIPE_ACCOUNT_WEBHOOK_SECRET: STRIPE_EMULATOR_ACCOUNTS_WEBHOOK_SECRET,
    STRIPE_API_BASE_URL: loopbackUrl(ports[STRIPE_EMULATOR_SERVICE]),
  }),
  emulatorEnv: {
    convex: {
      STRIPE_SECRET_KEY: STRIPE_EMULATOR_SECRET_KEY,
      STRIPE_WEBHOOK_SECRET: STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET,
      STRIPE_ACCOUNT_WEBHOOK_SECRET: STRIPE_EMULATOR_ACCOUNTS_WEBHOOK_SECRET,
      // Any value: the emulator's origin, whichever port the launcher picks.
      STRIPE_API_BASE_URL: true,
    },
  },
};

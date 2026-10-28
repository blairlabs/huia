/// <reference types="node" />
// `pnpm db:reset` empties the database, so it resets the Stripe emulator too:
// otherwise connected accounts (say, Kiwi Code Club after onboarding) and open
// checkouts would outlive the rows that point at them.
import { rmSync } from "node:fs";
import { ROOT } from "../../lib/convex.ts";
import { readSavedPorts } from "../../lib/ports.ts";
import { loopbackUrl } from "../../lib/urls.ts";
import { STRIPE_EMULATOR_SERVICE, STRIPE_EMULATOR_STATE_FILE } from "./config.ts";
import { header, json, type Route } from "./http.ts";

const RESET_PATH = "/__emulator/reset";
// Saved ports are per checkout, so the emulator on this checkout's port may
// belong to another checkout once ours stopped. It only resets for its own.
const ROOT_HEADER = "X-Lectern-Root";

/** Served by the emulator. `clearAndReseed` empties its state and restores the fixture accounts. */
export function resetRoute(clearAndReseed: () => void): Route {
  return {
    method: "POST",
    pattern: new RegExp(`^${RESET_PATH}$`),
    handler: (req) => {
      if (header(req, ROOT_HEADER) !== ROOT) {
        return json({ error: "This emulator belongs to another checkout" }, 409);
      }
      clearAndReseed();
      return json({ reset: true });
    },
  };
}

/**
 * Resets this checkout's emulator in place when it is running, else deletes
 * its state file so the next start begins from the seeded accounts.
 */
export async function resetStripeEmulator(): Promise<void> {
  const port = readSavedPorts()[STRIPE_EMULATOR_SERVICE];
  if (port !== undefined) {
    try {
      const response = await fetch(`${loopbackUrl(port)}${RESET_PATH}`, {
        method: "POST",
        headers: { [ROOT_HEADER]: ROOT },
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) return;
    } catch {
      // Not running.
    }
  }
  rmSync(STRIPE_EMULATOR_STATE_FILE, { force: true });
}

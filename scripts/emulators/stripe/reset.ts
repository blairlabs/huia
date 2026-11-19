/// <reference types="node" />
import { rmSync } from "node:fs";
import { ROOT } from "../../lib/convex.ts";
import { readSavedPorts } from "../../lib/ports.ts";
import { loopbackUrl } from "../../lib/urls.ts";
import { STRIPE_EMULATOR_SERVICE, STRIPE_EMULATOR_STATE_FILE } from "./config.ts";
import { header, json, type Route } from "./http.ts";

const RESET_PATH = "/__emulator/reset";

const ROOT_HEADER = "X-Trestle-Root";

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
    } catch {}
  }

  rmSync(STRIPE_EMULATOR_STATE_FILE, { force: true });
}

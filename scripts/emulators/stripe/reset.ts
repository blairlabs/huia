/// <reference types="node" />
import { rmSync } from "node:fs";
import { Data, Result } from "effect";
import { ROOT } from "../../lib/convex.ts";
import { readSavedPorts } from "../../lib/ports.ts";
import { runScriptEffect } from "../../lib/runScriptEffect.ts";
import { loopbackUrl } from "../../lib/urls.ts";
import { STRIPE_EMULATOR_SERVICE, STRIPE_EMULATOR_STATE_FILE } from "./config.ts";
import { header, json } from "./http.ts";
import type { Route } from "./http.ts";

const RESET_PATH = "/__emulator/reset";

const ROOT_HEADER = "X-Huia-Root";

/** Builds the `POST /__emulator/reset` route, verifying the `X-Huia-Root` header matches `ROOT` before running `clearAndReseed`. */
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

/** Failure returned when the Stripe emulator reset cannot tell whether an emulator is running or cannot remove its persisted state. */
export class StripeEmulatorResetError extends Data.TaggedError("StripeEmulatorResetError")<{
  readonly operation: "resetStripeEmulator";
  readonly reason: "PortsUnreadable" | "StateFileNotRemoved";
  readonly message: string;
  readonly cause: unknown;
}> {}

function isUnreachable(cause: unknown): boolean {
  if (cause instanceof TypeError && cause.cause !== undefined) return true;

  return cause instanceof DOMException && cause.name === "TimeoutError";
}

async function requestReset(port: number): Promise<boolean> {
  try {
    const response = await fetch(`${loopbackUrl(port)}${RESET_PATH}`, {
      method: "POST",
      headers: { [ROOT_HEADER]: ROOT },
      signal: AbortSignal.timeout(2000),
    });

    return response.ok;
  } catch (cause) {
    if (isUnreachable(cause)) return false;
    throw cause;
  }
}

/**
 * Resets the running Stripe emulator over HTTP when reachable for this checkout, falling back to deleting the persisted state file.
 *
 * @param files - Optional state and saved-ports file paths, for tests.
 * @returns Nothing on success, or `StripeEmulatorResetError` when the saved ports cannot be read or the state file cannot be removed. An emulator that refuses, times out or belongs to another checkout is not a failure.
 * @throws {unknown} Any fetch failure that is not a network failure or timeout, which is a defect.
 */
export async function resetStripeEmulator(
  files: { stateFile?: string; portsFile?: string } = {},
): Promise<Result.Result<void, StripeEmulatorResetError>> {
  const { stateFile = STRIPE_EMULATOR_STATE_FILE, portsFile } = files;
  const ports = await runScriptEffect(readSavedPorts(portsFile));

  if (Result.isFailure(ports)) {
    return Result.fail(
      new StripeEmulatorResetError({
        operation: "resetStripeEmulator",
        reason: "PortsUnreadable",
        message: `The saved dev ports could not be read, so it is unknown whether the Stripe emulator is running: ${ports.failure.message}`,
        cause: ports.failure,
      }),
    );
  }

  const port = ports.success[STRIPE_EMULATOR_SERVICE];

  if (port !== undefined && (await requestReset(port))) return Result.succeed(undefined);

  try {
    rmSync(stateFile, { force: true });
  } catch (cause) {
    return Result.fail(
      new StripeEmulatorResetError({
        operation: "resetStripeEmulator",
        reason: "StateFileNotRemoved",
        message: `The Stripe emulator state file ${stateFile} could not be removed. Fix its permissions or delete it, then retry.`,
        cause,
      }),
    );
  }

  return Result.succeed(undefined);
}

/// <reference types="node" />
import { Data, Effect, FileSystem } from "effect";
import { HttpClient } from "effect/http";
import { ROOT } from "../../lib/convex.ts";
import { failWithErrno } from "../../lib/errno.ts";
import { isNetworkFailure } from "../../lib/fetchFailure.ts";
import { readSavedPorts } from "../../lib/ports.ts";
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

/**
 * Asks the emulator on `port` to reset itself.
 *
 * @returns Whether it did; an emulator that refuses, times out or cannot be reached did not. Any other request failure is a defect.
 */
const requestReset = Effect.fnUntraced(
  function* (port: number) {
    const response = yield* HttpClient.post(`${loopbackUrl(port)}${RESET_PATH}`, {
      headers: { [ROOT_HEADER]: ROOT },
    });

    return response.status >= 200 && response.status < 300;
  },
  Effect.timeout("2 seconds"),
  Effect.catchTags({
    TimeoutError: () => Effect.succeed(false),
    HttpClientError: (error) =>
      isNetworkFailure(error.cause) ? Effect.succeed(false) : Effect.die(error),
  }),
);

/**
 * Resets the running Stripe emulator over HTTP when reachable for this checkout, falling back to deleting the persisted state file.
 *
 * @param files - Optional state and saved-ports file paths, for tests.
 * @returns Nothing on success, or `StripeEmulatorResetError` when the saved ports cannot be read or the state file cannot be removed. An emulator that refuses, times out or belongs to another checkout is not a failure.
 */
export const resetStripeEmulator = Effect.fn("resetStripeEmulator")(function* (
  files: { stateFile?: string; portsFile?: string } = {},
) {
  const { stateFile = STRIPE_EMULATOR_STATE_FILE, portsFile } = files;
  const fs = yield* FileSystem.FileSystem;

  const ports = yield* readSavedPorts(portsFile).pipe(
    Effect.catchTag("PortStateError", (cause) =>
      Effect.fail(
        new StripeEmulatorResetError({
          operation: "resetStripeEmulator",
          reason: "PortsUnreadable",
          message: `The saved dev ports could not be read, so it is unknown whether the Stripe emulator is running: ${cause.message}`,
          cause,
        }),
      ),
    ),
  );

  const port: number | undefined = ports[STRIPE_EMULATOR_SERVICE];

  if (port !== undefined && (yield* requestReset(port))) return;

  yield* fs.remove(stateFile, { force: true }).pipe(
    Effect.catchTag(
      "PlatformError",
      failWithErrno(
        ({ cause }) =>
          new StripeEmulatorResetError({
            operation: "resetStripeEmulator",
            reason: "StateFileNotRemoved",
            message: `The Stripe emulator state file ${stateFile} could not be removed. Fix its permissions or delete it, then retry.`,
            cause,
          }),
      ),
    ),
  );
});

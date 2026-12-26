import * as Data from "effect/Data";
import * as Result from "effect/Result";

/** Parsed connection details extracted from a local emulator URL. */
export type EmulatorEndpoint = {
  host: string;
  port: number | undefined;
  secure: boolean;
};

/** Environment variables that hold a local emulator URL. */
export type EmulatorUrlEnvName = "STRIPE_API_BASE_URL";

/** Failure returned when an emulator URL environment variable is not an absolute URL. */
export class EmulatorUrlError extends Data.TaggedError("EmulatorUrlError")<{
  readonly operation: "parseEmulatorUrl";
  readonly reason: "InvalidUrl";
  readonly envName: EmulatorUrlEnvName;
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Parses the emulator URL held in `envName` into an `EmulatorEndpoint`.
 *
 * @returns The endpoint, or `EmulatorUrlError` when `value` is not an absolute URL.
 * @throws {unknown} Rethrows a non-`TypeError` failure from `new URL` as a defect.
 */
export function parseEmulatorUrl(
  envName: EmulatorUrlEnvName,
  value: string,
): Result.Result<EmulatorEndpoint, EmulatorUrlError> {
  const url = Result.try({
    try: () => new URL(value),
    catch: (cause) => {
      if (!(cause instanceof TypeError)) throw cause;

      return new EmulatorUrlError({
        operation: "parseEmulatorUrl",
        reason: "InvalidUrl",
        envName,
        message: `${envName} is not a valid URL. Set it to the emulator's absolute URL, such as http://127.0.0.1:12111.`,
        cause,
      });
    },
  });

  return Result.map(url, (parsed) => ({
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : undefined,
    secure: parsed.protocol === "https:",
  }));
}

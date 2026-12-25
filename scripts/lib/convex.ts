/// <reference types="node" />
import { tmpdir } from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { Config, Console, Data, Effect, FileSystem, Option, Predicate, Result } from "effect";
import { parseJson } from "../../shared/json.ts";
import type { JsonValue } from "../../shared/json.ts";
import { dieWithErrno, failWithErrno } from "./errno.ts";
import { isRecord } from "./json.ts";
import { isPortFree } from "./ports.ts";
import { loopbackUrl } from "./urls.ts";

/** Absolute path to the repository root directory. */
export const ROOT = path.resolve(import.meta.dirname, "../..");

/** Absolute path to the local `convex` CLI binary in `node_modules/.bin`. */
export const CONVEX_BIN = path.join(ROOT, "node_modules/.bin/convex");

/** Absolute path to the checkout's `.env.local` file. */
export const ENV_LOCAL = path.join(ROOT, ".env.local");
const LOCAL_BACKEND_CONFIG = path.join(ROOT, ".convex/local/default/config.json");

/** Target Convex deployment: either the local anonymous backend or a named cloud deployment. */
export type ConvexTarget = { kind: "local" } | { kind: "cloud"; deployment: string };

/** Failure returned when the local Convex backend config or `.env.local` cannot be read, parsed, or written. */
export class ConvexLocalConfigError extends Data.TaggedError("ConvexLocalConfigError")<{
  readonly operation: "readLocalBackendConfig" | "moveLocalBackendOffTakenPorts";
  readonly reason: "ReadFailed" | "InvalidJson" | "WriteFailed";
  readonly path: string;
  readonly errorCode: string | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Tells whether `filePath` can be found, treating one that cannot be checked as missing. */
const fileExists = Effect.fnUntraced(function* (filePath: string) {
  const fs = yield* FileSystem.FileSystem;

  return yield* Effect.orElseSucceed(fs.exists(filePath), () => false);
});

/**
 * Reads `CONVEX_DEPLOYMENT` from the process environment or `.env.local`.
 *
 * @returns The configured deployment, or `undefined` when neither sets one.
 * @throws {Error} Node's own error, as a defect, when `.env.local` exists but cannot be read.
 */
export const configuredDeployment = Effect.fn("configuredDeployment")(function* () {
  const deployment = yield* Config.option(Config.String("CONVEX_DEPLOYMENT")).pipe(
    Effect.catchTag("ConfigError", Effect.die),
  );

  if (Option.isSome(deployment)) return deployment.value;

  if (!(yield* fileExists(ENV_LOCAL))) return undefined;
  const fs = yield* FileSystem.FileSystem;

  const text = yield* fs
    .readFileString(ENV_LOCAL)
    .pipe(Effect.catchTag("PlatformError", dieWithErrno));

  return parseEnv(text).CONVEX_DEPLOYMENT || undefined;
});

/** Maps a `CONVEX_DEPLOYMENT` value to a `ConvexTarget`, treating empty, `anonymous:`, and `local:` values as `"local"`. */
export function convexTargetFor(deployment: string | undefined): ConvexTarget {
  if (!deployment || /^(?:anonymous|local):/.test(deployment)) return { kind: "local" };

  return { kind: "cloud", deployment };
}

/** Resolves the active `ConvexTarget` from `CONVEX_DEPLOYMENT` in the process environment or `.env.local`, defaulting to `"local"`. */
export const readConvexTarget = Effect.fn("readConvexTarget")(function* () {
  return convexTargetFor(yield* configuredDeployment());
});

/** Returns `"/tmp"` on non-Windows when `tmpdir()` points to a sandboxed Antigravity run path so Convex socket paths stay short, otherwise `undefined`. */
export function convexTempOverride(): string | undefined {
  const tempRoot = tmpdir();

  if (process.platform !== "win32" && /\/antigravity-tmp\/[^/]+\/run-[^/]+$/.test(tempRoot)) {
    return "/tmp";
  }

  return undefined;
}

/** Builds the subprocess environment for running the Convex CLI against `target`. */
export function convexProcessEnv(target: ConvexTarget): NodeJS.ProcessEnv {
  return target.kind === "local"
    ? {
        ...process.env,
        CONVEX_AGENT_MODE: "anonymous",
        TMPDIR: convexTempOverride() ?? process.env.TMPDIR,
      }
    : { ...process.env, CONVEX_DEPLOYMENT: target.deployment };
}

/** Ports and admin key of a local Convex backend, as stored in its `config.json`. */
export type LocalBackendConfig = { ports: { cloud: number; site: number }; adminKey: string };

type ConfigOperation = ConvexLocalConfigError["operation"];

/** Builds the `PlatformError` handler that fails with `ConvexLocalConfigError` for `filePath`, carrying the errno code. */
function configFileFailure(
  operation: ConfigOperation,
  reason: "ReadFailed" | "WriteFailed",
  filePath: string,
) {
  return failWithErrno(
    ({ errorCode, cause }) =>
      new ConvexLocalConfigError({
        operation,
        reason,
        path: filePath,
        errorCode,
        message: `${filePath} could not be ${reason === "ReadFailed" ? "read" : "written"} (${errorCode ?? "unknown error"}). Fix the file permissions and retry.`,
        cause,
      }),
  );
}

/**
 * Read and parse the backend config file at `configPath`.
 *
 * @returns The parsed JSON, `undefined` when the file does not exist, or `ConvexLocalConfigError` when it cannot be read or is not valid JSON.
 */
const readLocalBackendFile = Effect.fnUntraced(function* (
  operation: ConfigOperation,
  configPath: string,
) {
  if (!(yield* fileExists(configPath))) return undefined;
  const fs = yield* FileSystem.FileSystem;

  const text = yield* fs
    .readFileString(configPath)
    .pipe(Effect.catchTag("PlatformError", configFileFailure(operation, "ReadFailed", configPath)));

  const parsed = parseJson(text);

  if (Result.isFailure(parsed)) {
    return yield* new ConvexLocalConfigError({
      operation,
      reason: "InvalidJson",
      path: configPath,
      errorCode: undefined,
      message: `${configPath} is not valid JSON. Delete .convex/local and run pnpm dev to recreate it.`,
      cause: parsed.failure,
    });
  }

  return parsed.success;
});

/**
 * Read the ports and admin key of the local backend at `configPath`.
 *
 * @returns The config, `undefined` when the file is missing or its shape is invalid, or `ConvexLocalConfigError` when it cannot be read or is not valid JSON.
 */
const readLocalBackendConfig = Effect.fnUntraced(function* (configPath: string) {
  const file = yield* readLocalBackendFile("readLocalBackendConfig", configPath);

  if (!isRecord(file) || !isRecord(file.ports)) return undefined;
  const { cloud, site } = file.ports;

  if (!Predicate.isNumber(cloud) || !Predicate.isNumber(site)) return undefined;

  if (!Predicate.isString(file.adminKey)) return undefined;
  const config: LocalBackendConfig = { ports: { cloud, site }, adminKey: file.adminKey };

  return config;
});

/**
 * Read the loopback HTTP site URL from `.convex/local/default/config.json`, or from `configPath` when given.
 *
 * @returns The URL, `undefined` when the file is missing or its shape is invalid, or `ConvexLocalConfigError` when the file cannot be read or is not valid JSON.
 */
export const readLocalConvexSiteUrl = Effect.fn("readLocalConvexSiteUrl")(function* (
  configPath: string = LOCAL_BACKEND_CONFIG,
) {
  const config = yield* readLocalBackendConfig(configPath);

  return config && loopbackUrl(config.ports.site);
});

/**
 * Check whether the backend answering on the config's cloud port accepts the config's admin key.
 *
 * @returns `false` when the port refuses, drops or does not speak HTTP, or when the key is rejected.
 * @throws {unknown} Any fetch failure that is not undici's network failure (a `TypeError` with a `cause`), as a defect such as an unsendable header.
 */
export const isOwnBackend = Effect.fn("isOwnBackend")((config: LocalBackendConfig) =>
  Effect.promise((signal) =>
    fetch(`${loopbackUrl(config.ports.cloud)}/api/v1/list_environment_variables`, {
      headers: { Authorization: `Convex ${config.adminKey}` },
      signal,
    }).then(
      (response) => response.ok,
      (cause: unknown) => {
        if (cause instanceof TypeError && cause.cause !== undefined) return false;
        throw cause;
      },
    ),
  ),
);

/**
 * Test whether every one of `ports` is free, stopping at the first one that is taken.
 *
 * @returns Whether all ports are free, or `PortProbeError` when a port cannot be tested.
 */
const arePortsFree = Effect.fnUntraced(function* (...ports: number[]) {
  for (const port of ports) {
    if (!(yield* isPortFree(port))) return false;
  }

  return true;
});

/** Saves the backend's new cloud `port`, and the site port after it, to the backend config and `.env.local`. */
const saveLocalBackendPort = Effect.fnUntraced(function* (
  fields: Readonly<Record<string, JsonValue>>,
  port: number,
) {
  const fs = yield* FileSystem.FileSystem;
  const operation = "moveLocalBackendOffTakenPorts";

  yield* fs
    .writeFileString(
      LOCAL_BACKEND_CONFIG,
      JSON.stringify({ ...fields, ports: { cloud: port, site: port + 1 } }),
    )
    .pipe(
      Effect.catchTag(
        "PlatformError",
        configFileFailure(operation, "WriteFailed", LOCAL_BACKEND_CONFIG),
      ),
    );

  yield* fs.readFileString(ENV_LOCAL).pipe(
    Effect.flatMap((text) =>
      fs.writeFileString(
        ENV_LOCAL,
        text
          .replace(/^VITE_CONVEX_URL=.*$/m, `VITE_CONVEX_URL=${loopbackUrl(port)}`)
          .replace(/^VITE_CONVEX_SITE_URL=.*$/m, `VITE_CONVEX_SITE_URL=${loopbackUrl(port + 1)}`),
      ),
    ),
    Effect.catchTag("PlatformError", configFileFailure(operation, "WriteFailed", ENV_LOCAL)),
  );
}, Effect.uninterruptible);

/**
 * Move the configured local backend to free ports when its ports are taken by another process, updating the backend config and `.env.local`.
 *
 * @returns Nothing when nothing needed to move or the move succeeded, `ConvexLocalConfigError` when a config file cannot be read, parsed or written, or `PortProbeError` when a port cannot be tested.
 */
export const moveLocalBackendOffTakenPorts = Effect.fn("moveLocalBackendOffTakenPorts")(
  function* () {
    const config = yield* readLocalBackendConfig(LOCAL_BACKEND_CONFIG);

    if (!config) return;
    const { cloud, site } = config.ports;

    if ((yield* arePortsFree(cloud, site)) || (yield* isOwnBackend(config))) return;
    let port = cloud + 2;

    while (!(yield* arePortsFree(port, port + 1))) port += 2;

    const fields = yield* readLocalBackendFile(
      "moveLocalBackendOffTakenPorts",
      LOCAL_BACKEND_CONFIG,
    );

    if (!isRecord(fields)) return;
    yield* saveLocalBackendPort(fields, port);
    yield* Console.log(
      `Port ${cloud} is taken by another checkout; moved this Convex backend to ${port}.`,
    );
  },
);

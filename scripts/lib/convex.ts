/// <reference types="node" />
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { Data, Result } from "effect";
import { parseJson } from "../../shared/json.ts";
import type { JsonValue } from "../../shared/json.ts";
import { errnoCode } from "./errno.ts";
import { isNumber, isRecord, isString } from "./json.ts";
import { isPortFree } from "./ports.ts";
import type { PortProbeError } from "./ports.ts";
import { runCommand } from "./runCommand.ts";
import type { CommandResult, CommandSpawnError } from "./runCommand.ts";
import { runScriptEffect } from "./runScriptEffect.ts";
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

/** Failure returned when the Convex CLI cannot be started or exits non-zero. */
export class ConvexCommandError extends Data.TaggedError("ConvexCommandError")<{
  readonly operation: "runConvex";
  readonly reason: "MissingExecutable" | "SpawnFailed" | "NonZeroExit";
  readonly args: readonly string[];
  readonly exitCode: number | null;
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Failure returned when the local Convex backend config or `.env.local` cannot be read, parsed, or written. */
export class ConvexLocalConfigError extends Data.TaggedError("ConvexLocalConfigError")<{
  readonly operation: "readLocalBackendConfig" | "moveLocalBackendOffTakenPorts";
  readonly reason: "ReadFailed" | "InvalidJson" | "WriteFailed";
  readonly path: string;
  readonly errorCode: string | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

function readEnvLocal(): Record<string, string | undefined> {
  return existsSync(ENV_LOCAL) ? parseEnv(readFileSync(ENV_LOCAL, "utf8")) : {};
}

function configuredDeployment(): string | undefined {
  return process.env.CONVEX_DEPLOYMENT || readEnvLocal().CONVEX_DEPLOYMENT || undefined;
}

/** Maps a `CONVEX_DEPLOYMENT` value to a `ConvexTarget`, treating empty, `anonymous:`, and `local:` values as `"local"`. */
export function convexTargetFor(deployment: string | undefined): ConvexTarget {
  if (!deployment || /^(?:anonymous|local):/.test(deployment)) return { kind: "local" };

  return { kind: "cloud", deployment };
}

/** Resolves the active `ConvexTarget` from `process.env.CONVEX_DEPLOYMENT` or `.env.local`, defaulting to `"local"`. */
export function readConvexTarget(): ConvexTarget {
  return convexTargetFor(configuredDeployment());
}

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

type RunOptions = { input?: string; quiet?: boolean };

async function stopConvexLeftovers(tempDir: string): Promise<void> {
  await runScriptEffect(runCommand("pkill", ["-TERM", "-f", tempDir]));
  rmSync(tempDir, { recursive: true, force: true });
}

/**
 * Run the project's Convex CLI against `target` with `args` under an isolated temporary directory, cleaning up leftover processes afterwards.
 *
 * @returns The CLI's stdout, or `ConvexCommandError` when the CLI is missing, cannot start, or exits non-zero.
 */
export async function runConvex(
  target: ConvexTarget,
  args: readonly string[],
  { input, quiet = false }: RunOptions = {},
): Promise<Result.Result<string, ConvexCommandError>> {
  const tempDir = mkdtempSync(
    path.join(
      (target.kind === "local" ? convexTempOverride() : undefined) ?? tmpdir(),
      "huia-convex-",
    ),
  );

  let result: Result.Result<CommandResult, CommandSpawnError>;

  try {
    result = await runScriptEffect(
      runCommand(CONVEX_BIN, args, {
        cwd: ROOT,
        env: { ...convexProcessEnv(target), TMPDIR: tempDir },
        input,
        onStderr: quiet ? undefined : (chunk) => process.stderr.write(chunk),
      }),
    );
  } finally {
    await stopConvexLeftovers(tempDir);
  }

  if (Result.isFailure(result)) {
    const missing = result.failure.reason === "MissingExecutable";

    return Result.fail(
      new ConvexCommandError({
        operation: "runConvex",
        reason: missing ? "MissingExecutable" : "SpawnFailed",
        args,
        exitCode: null,
        message: missing
          ? `Convex CLI not found at ${CONVEX_BIN}. Run pnpm install and retry.`
          : `convex ${args.join(" ")} could not be started: ${result.failure.message}`,
        cause: result.failure,
      }),
    );
  }

  const { code, stderr, stdout } = result.success;

  if (code !== 0) {
    return Result.fail(
      new ConvexCommandError({
        operation: "runConvex",
        reason: "NonZeroExit",
        args,
        exitCode: code,
        message: [
          `convex ${args.join(" ")} exited with ${code}`,
          stderr.trim(),
          "Fix what the Convex CLI reported, then run the command again.",
        ]
          .filter(Boolean)
          .join("\n"),
      }),
    );
  }

  return Result.succeed(stdout);
}

/** Ports and admin key of a local Convex backend, as stored in its `config.json`. */
export type LocalBackendConfig = { ports: { cloud: number; site: number }; adminKey: string };

type ConfigOperation = ConvexLocalConfigError["operation"];

/**
 * Run a synchronous file operation on a Convex local config path.
 *
 * @returns The action's result, or `ConvexLocalConfigError` carrying the errno code when it throws.
 */
function configFileStep<A>(
  operation: ConfigOperation,
  reason: "ReadFailed" | "WriteFailed",
  filePath: string,
  action: () => A,
): Result.Result<A, ConvexLocalConfigError> {
  try {
    return Result.succeed(action());
  } catch (cause) {
    const errorCode = errnoCode(cause);

    return Result.fail(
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
}

/**
 * Read and parse the backend config file at `configPath`.
 *
 * @returns The parsed JSON, `undefined` when the file does not exist, or `ConvexLocalConfigError` when it cannot be read or is not valid JSON.
 */
function readLocalBackendFile(
  operation: ConfigOperation,
  configPath: string,
): Result.Result<JsonValue | undefined, ConvexLocalConfigError> {
  if (!existsSync(configPath)) return Result.succeed(undefined);

  const text = configFileStep(operation, "ReadFailed", configPath, () =>
    readFileSync(configPath, "utf8"),
  );

  if (Result.isFailure(text)) return Result.fail(text.failure);
  const parsed = parseJson(text.success);

  if (Result.isFailure(parsed)) {
    return Result.fail(
      new ConvexLocalConfigError({
        operation,
        reason: "InvalidJson",
        path: configPath,
        errorCode: undefined,
        message: `${configPath} is not valid JSON. Delete .convex/local and run pnpm dev to recreate it.`,
        cause: parsed.failure,
      }),
    );
  }

  return Result.succeed(parsed.success);
}

/**
 * Read the ports and admin key of the local backend at `configPath`.
 *
 * @returns The config, `undefined` when the file is missing or its shape is invalid, or `ConvexLocalConfigError` when it cannot be read or is not valid JSON.
 */
function readLocalBackendConfig(
  configPath: string,
): Result.Result<LocalBackendConfig | undefined, ConvexLocalConfigError> {
  const parsed = readLocalBackendFile("readLocalBackendConfig", configPath);

  if (Result.isFailure(parsed)) return Result.fail(parsed.failure);
  const file = parsed.success;

  if (!isRecord(file) || !isRecord(file.ports)) return Result.succeed(undefined);
  const { cloud, site } = file.ports;

  if (!isNumber(cloud) || !isNumber(site)) return Result.succeed(undefined);

  if (!isString(file.adminKey)) return Result.succeed(undefined);

  return Result.succeed({ ports: { cloud, site }, adminKey: file.adminKey });
}

/**
 * Read the loopback HTTP site URL from `.convex/local/default/config.json`, or from `configPath` when given.
 *
 * @returns The URL, `undefined` when the file is missing or its shape is invalid, or `ConvexLocalConfigError` when the file cannot be read or is not valid JSON.
 */
export function readLocalConvexSiteUrl(
  configPath = LOCAL_BACKEND_CONFIG,
): Result.Result<string | undefined, ConvexLocalConfigError> {
  const config = readLocalBackendConfig(configPath);

  if (Result.isFailure(config)) return Result.fail(config.failure);

  return Result.succeed(config.success && loopbackUrl(config.success.ports.site));
}

/**
 * Check whether the backend answering on the config's cloud port accepts the config's admin key.
 *
 * @returns `false` when the port refuses, drops or does not speak HTTP, or when the key is rejected.
 * @throws {unknown} Any fetch failure that is not undici's network failure (a `TypeError` with a `cause`), which is a defect such as an unsendable header.
 */
export async function isOwnBackend(config: LocalBackendConfig): Promise<boolean> {
  try {
    const response = await fetch(
      `${loopbackUrl(config.ports.cloud)}/api/v1/list_environment_variables`,
      { headers: { Authorization: `Convex ${config.adminKey}` } },
    );

    return response.ok;
  } catch (cause) {
    if (cause instanceof TypeError && cause.cause !== undefined) return false;
    throw cause;
  }
}

/**
 * Test whether every one of `ports` is free, stopping at the first one that is taken.
 *
 * @returns Whether all ports are free, or `PortProbeError` when a port cannot be tested.
 */
async function arePortsFree(...ports: number[]): Promise<Result.Result<boolean, PortProbeError>> {
  for (const port of ports) {
    const free = await runScriptEffect(isPortFree(port));

    if (Result.isFailure(free) || !free.success) return free;
  }

  return Result.succeed(true);
}

/**
 * Move the configured local backend to free ports when its ports are taken by another process, updating the backend config and `.env.local`.
 *
 * @returns `undefined` when nothing needed to move or the move succeeded, `ConvexLocalConfigError` when a config file cannot be read, parsed or written, or `PortProbeError` when a port cannot be tested.
 */
async function moveLocalBackendOffTakenPorts(): Promise<
  Result.Result<void, ConvexLocalConfigError | PortProbeError>
> {
  const operation = "moveLocalBackendOffTakenPorts";
  const config = readLocalBackendConfig(LOCAL_BACKEND_CONFIG);

  if (Result.isFailure(config)) return Result.fail(config.failure);

  if (!config.success) return Result.succeed(undefined);
  const { cloud, site } = config.success.ports;
  const free = await arePortsFree(cloud, site);

  if (Result.isFailure(free)) return Result.fail(free.failure);

  if (free.success || (await isOwnBackend(config.success))) return Result.succeed(undefined);

  let port = cloud + 2;
  let candidate = await arePortsFree(port, port + 1);

  while (Result.isSuccess(candidate) && !candidate.success) {
    port += 2;
    candidate = await arePortsFree(port, port + 1);
  }

  if (Result.isFailure(candidate)) return Result.fail(candidate.failure);
  const fields = readLocalBackendFile(operation, LOCAL_BACKEND_CONFIG);

  if (Result.isFailure(fields)) return Result.fail(fields.failure);

  if (!isRecord(fields.success)) return Result.succeed(undefined);
  const nextFields = fields.success;

  const configWritten = configFileStep(operation, "WriteFailed", LOCAL_BACKEND_CONFIG, () =>
    writeFileSync(
      LOCAL_BACKEND_CONFIG,
      JSON.stringify({ ...nextFields, ports: { cloud: port, site: port + 1 } }),
    ),
  );

  if (Result.isFailure(configWritten)) return Result.fail(configWritten.failure);

  const envWritten = configFileStep(operation, "WriteFailed", ENV_LOCAL, () =>
    writeFileSync(
      ENV_LOCAL,
      readFileSync(ENV_LOCAL, "utf8")
        .replace(/^VITE_CONVEX_URL=.*$/m, `VITE_CONVEX_URL=${loopbackUrl(port)}`)
        .replace(/^VITE_CONVEX_SITE_URL=.*$/m, `VITE_CONVEX_SITE_URL=${loopbackUrl(port + 1)}`),
    ),
  );

  if (Result.isFailure(envWritten)) return Result.fail(envWritten.failure);
  console.log(`Port ${cloud} is taken by another checkout; moved this Convex backend to ${port}.`);

  return Result.succeed(undefined);
}

/**
 * Move configured local backends off conflicting ports, or create a local backend when none is configured.
 *
 * @returns `true` only after running setup for an unconfigured local target, otherwise `false`; `ConvexLocalConfigError` when the backend config or `.env.local` cannot be read or written, `PortProbeError` when a port cannot be tested, or `ConvexCommandError` when setup fails.
 */
export async function ensureLocalDeployment(
  target: ConvexTarget,
): Promise<Result.Result<boolean, ConvexLocalConfigError | ConvexCommandError | PortProbeError>> {
  if (target.kind !== "local") return Result.succeed(false);

  if (configuredDeployment()) {
    const moved = await moveLocalBackendOffTakenPorts();

    if (Result.isFailure(moved)) return Result.fail(moved.failure);

    return Result.succeed(false);
  }

  console.log("Creating a local Convex backend for this checkout…");
  const created = await runConvex(target, ["dev", "--once", "--typecheck", "disable"]);

  if (Result.isFailure(created)) return Result.fail(created.failure);

  return Result.succeed(true);
}

function changedEnvNames(
  current: Record<string, string | undefined>,
  desired: Record<string, string>,
): string[] {
  return Object.keys(desired).filter((name) => current[name] !== desired[name]);
}

function formatDotenvValue(value: string): string | null {
  if (value === "") return '""';

  if (value.includes("\n") || value.includes("\r")) return null;

  if (isDotenvUnquoted(value)) return value;

  if (!value.includes("'")) return `'${value}'`;

  if (!value.includes('"') && !value.includes(String.raw`\n`) && !value.includes(String.raw`\r`)) {
    return `"${value}"`;
  }

  return null;
}

function isDotenvUnquoted(value: string): boolean {
  if (value.length === 0 || value !== value.trim()) return false;

  if (/[\r\n#]/.test(value)) return false;

  return !/^(['"`])[\s\S]*\1$/.test(value);
}

/**
 * Update Convex environment variables on `target` whose current values differ from `values`.
 *
 * @returns The changed variable names, or `ConvexCommandError` when any Convex CLI call fails.
 */
export async function syncConvexEnv(
  target: ConvexTarget,
  values: Record<string, string>,
): Promise<Result.Result<string[], ConvexCommandError>> {
  const listed = await runConvex(target, ["env", "list", "--include-values"], { quiet: true });

  if (Result.isFailure(listed)) return Result.fail(listed.failure);
  const changed = changedEnvNames(parseEnv(listed.success), values);

  if (changed.length === 0) return Result.succeed([]);

  const lines: string[] = [];
  const raw: string[] = [];

  for (const name of changed) {
    const formatted = formatDotenvValue(values[name]);

    if (formatted === null) raw.push(name);
    else lines.push(`${name}=${formatted}`);
  }

  if (lines.length > 0) {
    const set = await runConvex(target, ["env", "set", "--force"], {
      input: `${lines.join("\n")}\n`,
      quiet: true,
    });

    if (Result.isFailure(set)) return Result.fail(set.failure);
  }

  for (const name of raw) {
    const set = await runConvex(target, ["env", "set", name], {
      input: `${values[name]}\n`,
      quiet: true,
    });

    if (Result.isFailure(set)) return Result.fail(set.failure);
  }

  return Result.succeed(changed);
}

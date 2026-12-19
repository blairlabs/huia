/// <reference types="node" />
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { Result } from "effect";
import { isNumber, isRecord, isString, parseJson } from "./json.ts";
import { isPortFree } from "./ports.ts";
import { runCommand, type CommandResult, type CommandSpawnError } from "./runCommand.ts";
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
  await runCommand("pkill", ["-TERM", "-f", tempDir]);
  rmSync(tempDir, { recursive: true, force: true });
}

/** Runs the project's Convex CLI against `target` with `args` under an isolated temporary directory, cleaning up leftover processes and returning stdout. */
export async function runConvex(
  target: ConvexTarget,
  args: readonly string[],
  { input, quiet = false }: RunOptions = {},
): Promise<string> {
  const tempDir = mkdtempSync(
    path.join(
      (target.kind === "local" ? convexTempOverride() : undefined) ?? tmpdir(),
      "huia-convex-",
    ),
  );

  let result: Result.Result<CommandResult, CommandSpawnError>;

  try {
    result = await runCommand(CONVEX_BIN, args, {
      cwd: ROOT,
      env: { ...convexProcessEnv(target), TMPDIR: tempDir },
      input,
      onStderr: quiet ? undefined : (chunk) => process.stderr.write(chunk),
    });
  } finally {
    await stopConvexLeftovers(tempDir);
  }

  if (Result.isFailure(result)) {
    if (result.failure.reason === "MissingExecutable") {
      throw new Error(`Convex CLI not found at ${CONVEX_BIN}`);
    }

    throw result.failure;
  }

  const { code, stderr, stdout } = result.success;

  if (code !== 0) throw new Error(`convex ${args.join(" ")} exited with ${code}\n${stderr}`.trim());

  return stdout;
}

type LocalBackendConfig = { ports: { cloud: number; site: number }; adminKey: string };

function readLocalBackendConfig(): LocalBackendConfig | undefined {
  if (!existsSync(LOCAL_BACKEND_CONFIG)) return undefined;
  const parsed = parseJson(readFileSync(LOCAL_BACKEND_CONFIG, "utf8"));

  if (!isRecord(parsed) || !isRecord(parsed.ports)) return undefined;
  const { cloud, site } = parsed.ports;

  if (!isNumber(cloud) || !isNumber(site)) return undefined;

  if (!isString(parsed.adminKey)) return undefined;

  return { ports: { cloud, site }, adminKey: parsed.adminKey };
}

/** Returns the loopback HTTP site URL from `.convex/local/default/config.json`, or `undefined` if the file is missing or its parsed shape is invalid. Malformed JSON propagates a parse error. */
export function readLocalConvexSiteUrl(): string | undefined {
  const config = readLocalBackendConfig();

  return config && loopbackUrl(config.ports.site);
}

async function isOwnBackend(config: LocalBackendConfig): Promise<boolean> {
  try {
    const response = await fetch(
      `${loopbackUrl(config.ports.cloud)}/api/v1/list_environment_variables`,
      { headers: { Authorization: `Convex ${config.adminKey}` } },
    );

    return response.ok;
  } catch {
    return false;
  }
}

async function arePortsFree(...ports: number[]): Promise<boolean> {
  for (const port of ports) {
    if (!Result.getOrThrow(await isPortFree(port))) return false;
  }

  return true;
}

async function moveLocalBackendOffTakenPorts(): Promise<void> {
  const config = readLocalBackendConfig();

  if (!config) return;
  const { cloud, site } = config.ports;

  if (await arePortsFree(cloud, site)) return;

  if (await isOwnBackend(config)) return;

  let port = cloud + 2;

  while (!(await arePortsFree(port, port + 1))) port += 2;
  const fields = parseJson(readFileSync(LOCAL_BACKEND_CONFIG, "utf8"));

  if (!isRecord(fields)) return;
  writeFileSync(
    LOCAL_BACKEND_CONFIG,
    JSON.stringify({ ...fields, ports: { cloud: port, site: port + 1 } }),
  );
  writeFileSync(
    ENV_LOCAL,
    readFileSync(ENV_LOCAL, "utf8")
      .replace(/^VITE_CONVEX_URL=.*$/m, `VITE_CONVEX_URL=${loopbackUrl(port)}`)
      .replace(/^VITE_CONVEX_SITE_URL=.*$/m, `VITE_CONVEX_SITE_URL=${loopbackUrl(port + 1)}`),
  );
  console.log(`Port ${cloud} is taken by another checkout; moved this Convex backend to ${port}.`);
}

/** Move configured local backends off conflicting ports. Return `true` only after running setup for an unconfigured local target. */
export async function ensureLocalDeployment(target: ConvexTarget): Promise<boolean> {
  if (target.kind !== "local") return false;

  if (configuredDeployment()) {
    await moveLocalBackendOffTakenPorts();

    return false;
  }

  console.log("Creating a local Convex backend for this checkout…");
  await runConvex(target, ["dev", "--once", "--typecheck", "disable"]);

  return true;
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

  if (!value.includes('"') && !value.includes("\\n") && !value.includes("\\r")) {
    return `"${value}"`;
  }

  return null;
}

function isDotenvUnquoted(value: string): boolean {
  if (value.length === 0 || value !== value.trim()) return false;

  if (/[\r\n#]/.test(value)) return false;

  return !/^(['"`])[\s\S]*\1$/.test(value);
}

/** Updates Convex environment variables on `target` whose current values differ from `values`, returning the changed variable names. */
export async function syncConvexEnv(
  target: ConvexTarget,
  values: Record<string, string>,
): Promise<string[]> {
  const current = parseEnv(
    await runConvex(target, ["env", "list", "--include-values"], { quiet: true }),
  );

  const changed = changedEnvNames(current, values);

  if (changed.length === 0) return [];

  const lines: string[] = [];
  const raw: string[] = [];

  for (const name of changed) {
    const formatted = formatDotenvValue(values[name]);

    if (formatted === null) raw.push(name);
    else lines.push(`${name}=${formatted}`);
  }

  if (lines.length > 0) {
    await runConvex(target, ["env", "set", "--force"], {
      input: `${lines.join("\n")}\n`,
      quiet: true,
    });
  }

  for (const name of raw) {
    await runConvex(target, ["env", "set", name], { input: `${values[name]}\n`, quiet: true });
  }

  return changed;
}

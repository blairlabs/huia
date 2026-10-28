/// <reference types="node" />
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { isNumber, isRecord, isString, parseJson } from "./json.ts";
import { isPortFree } from "./ports.ts";
import { runCommand } from "./runCommand.ts";
import { loopbackUrl } from "./urls.ts";

export const ROOT = path.resolve(import.meta.dirname, "../..");
export const CONVEX_BIN = path.join(ROOT, "node_modules/.bin/convex");
export const ENV_LOCAL = path.join(ROOT, ".env.local");
const LOCAL_BACKEND_CONFIG = path.join(ROOT, ".convex/local/default/config.json");

/**
 * Which Convex deployment `convex dev` targets. With no configured deployment
 * (or an anonymous/local one) we run a local backend whose state lives in
 * `.convex/local/default`. A cloud deployment in `.env.local` is used as is.
 */
export type ConvexTarget = { kind: "local" } | { kind: "cloud"; deployment: string };

function readEnvLocal(): Record<string, string | undefined> {
  return existsSync(ENV_LOCAL) ? parseEnv(readFileSync(ENV_LOCAL, "utf8")) : {};
}

function configuredDeployment(): string | undefined {
  return process.env.CONVEX_DEPLOYMENT || readEnvLocal().CONVEX_DEPLOYMENT || undefined;
}

/** The target a CONVEX_DEPLOYMENT value selects. */
export function convexTargetFor(deployment: string | undefined): ConvexTarget {
  if (!deployment || /^(?:anonymous|local):/.test(deployment)) return { kind: "local" };

  return { kind: "cloud", deployment };
}

export function readConvexTarget(): ConvexTarget {
  return convexTargetFor(configuredDeployment());
}

/**
 * Environment for Convex CLI processes. Local mode never prompts for a login;
 * cloud mode names its deployment explicitly, whatever .env.local says.
 */
export function convexProcessEnv(target: ConvexTarget): NodeJS.ProcessEnv {
  return target.kind === "local"
    ? { ...process.env, CONVEX_AGENT_MODE: "anonymous" }
    : { ...process.env, CONVEX_DEPLOYMENT: target.deployment };
}

type RunOptions = { input?: string; quiet?: boolean };

/**
 * Runs a one-off Convex CLI command and resolves with its stdout. Against a
 * local deployment the CLI reuses the running backend or starts a temporary
 * one, so this works whether or not `pnpm dev` is running.
 */
export async function runConvex(
  target: ConvexTarget,
  args: readonly string[],
  { input, quiet = false }: RunOptions = {},
): Promise<string> {
  const result = await runCommand(CONVEX_BIN, args, {
    cwd: ROOT,
    env: convexProcessEnv(target),
    input,
    onStderr: quiet ? undefined : (chunk) => process.stderr.write(chunk),
  });

  if (result.missing) throw new Error(`Convex CLI not found at ${CONVEX_BIN}`);

  if (result.code !== 0) {
    throw new Error(`convex ${args.join(" ")} exited with ${result.code}\n${result.stderr}`.trim());
  }

  return result.stdout;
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

/**
 * Origin of the local backend's HTTP actions (webhook endpoints). Read on
 * each call: the launcher may move the backend to other ports at startup.
 */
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

/**
 * Every anonymous deployment is named `anonymous-agent`, so when another
 * checkout's backend holds this checkout's saved ports, the Convex CLI takes
 * it for its own and refuses to start. Move this checkout's backend to free
 * ports first. A backend that accepts our admin key is our own and stays put.
 */
async function moveLocalBackendOffTakenPorts(): Promise<void> {
  const config = readLocalBackendConfig();

  if (!config) return;
  const { cloud, site } = config.ports;

  if ((await isPortFree(cloud)) && (await isPortFree(site))) return;

  if (await isOwnBackend(config)) return;

  let port = cloud + 2;

  while (!((await isPortFree(port)) && (await isPortFree(port + 1)))) port += 2;
  config.ports = { cloud: port, site: port + 1 };
  writeFileSync(LOCAL_BACKEND_CONFIG, JSON.stringify(config));
  // `convex dev` rewrites these too, but only after Vite has read them.
  writeFileSync(
    ENV_LOCAL,
    readFileSync(ENV_LOCAL, "utf8")
      .replace(/^VITE_CONVEX_URL=.*$/m, `VITE_CONVEX_URL=${loopbackUrl(port)}`)
      .replace(/^VITE_CONVEX_SITE_URL=.*$/m, `VITE_CONVEX_SITE_URL=${loopbackUrl(port + 1)}`),
  );
  console.log(`Port ${cloud} is taken by another checkout; moved this Convex backend to ${port}.`);
}

/**
 * Creates the anonymous local deployment on first use (writing `.env.local`)
 * and pushes the functions once. Returns false if one was already configured.
 */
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

/** Names in `desired` whose value differs from `current`. */
function changedEnvNames(
  current: Record<string, string | undefined>,
  desired: Record<string, string>,
): string[] {
  return Object.keys(desired).filter((name) => current[name] !== desired[name]);
}

/**
 * The value half of one `convex env set` assignment.
 * `env set` with no name parses stdin with dotenv, which only decodes `\n`
 * and `\r` inside double quotes. Returns null when no dotenv encoding
 * round-trips. The caller then passes that value raw on `env set NAME`'s
 * stdin, which strips one trailing newline and stores the rest unchanged.
 * A raw newline or CR always takes that path. Dotenv rewrites a CR to LF
 * before parsing, and a multiline value is not embedded in the batch.
 */
function formatDotenvValue(value: string): string | null {
  if (value === "") return '""';

  if (value.includes("\n") || value.includes("\r")) return null;

  if (isDotenvUnquoted(value)) return value;

  // Single quotes are literal, including backslashes and `#`.
  if (!value.includes("'")) return `'${value}'`;

  // Double quotes decode `\n` and `\r`. A value that already contains those
  // two-character sequences, or a `"`, cannot round-trip this way.
  if (!value.includes('"') && !value.includes("\\n") && !value.includes("\\r")) {
    return `"${value}"`;
  }

  return null;
}

function isDotenvUnquoted(value: string): boolean {
  if (value.length === 0 || value !== value.trim()) return false;

  if (/[\r\n#]/.test(value)) return false;

  // dotenv unwraps a value that is itself wrapped in matching quotes.
  return !/^(['"`])[\s\S]*\1$/.test(value);
}

/**
 * Sets `values` on the target deployment, writing only the ones that differ.
 * Returns the changed names; values are passed on stdin and never printed.
 * Run before `convex dev` starts so its first push (which evaluates
 * auth.config.ts) already sees the new values.
 */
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

  // `env set NAME` takes stdin as the value and strips one trailing newline.
  for (const name of raw) {
    await runConvex(target, ["env", "set", name], { input: `${values[name]}\n`, quiet: true });
  }

  return changed;
}

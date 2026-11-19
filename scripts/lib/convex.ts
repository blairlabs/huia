/// <reference types="node" />
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { isNumber, isRecord, isString, parseJson } from "./json.ts";
import { isPortFree } from "./ports.ts";
import { runCommand, type CommandResult } from "./runCommand.ts";
import { loopbackUrl } from "./urls.ts";

export const ROOT = path.resolve(import.meta.dirname, "../..");
export const CONVEX_BIN = path.join(ROOT, "node_modules/.bin/convex");
export const ENV_LOCAL = path.join(ROOT, ".env.local");
const LOCAL_BACKEND_CONFIG = path.join(ROOT, ".convex/local/default/config.json");

export type ConvexTarget = { kind: "local" } | { kind: "cloud"; deployment: string };

function readEnvLocal(): Record<string, string | undefined> {
  return existsSync(ENV_LOCAL) ? parseEnv(readFileSync(ENV_LOCAL, "utf8")) : {};
}

function configuredDeployment(): string | undefined {
  return process.env.CONVEX_DEPLOYMENT || readEnvLocal().CONVEX_DEPLOYMENT || undefined;
}

export function convexTargetFor(deployment: string | undefined): ConvexTarget {
  if (!deployment || /^(?:anonymous|local):/.test(deployment)) return { kind: "local" };

  return { kind: "cloud", deployment };
}

export function readConvexTarget(): ConvexTarget {
  return convexTargetFor(configuredDeployment());
}

export function convexTempOverride(): string | undefined {
  const tempRoot = tmpdir();

  if (process.platform !== "win32" && /\/antigravity-tmp\/[^/]+\/run-[^/]+$/.test(tempRoot)) {
    return "/tmp";
  }

  return undefined;
}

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

export async function runConvex(
  target: ConvexTarget,
  args: readonly string[],
  { input, quiet = false }: RunOptions = {},
): Promise<string> {
  const tempDir = mkdtempSync(
    path.join(
      (target.kind === "local" ? convexTempOverride() : undefined) ?? tmpdir(),
      "lectern-convex-",
    ),
  );

  let result: CommandResult;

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

async function moveLocalBackendOffTakenPorts(): Promise<void> {
  const config = readLocalBackendConfig();

  if (!config) return;
  const { cloud, site } = config.ports;

  if ((await isPortFree(cloud)) && (await isPortFree(site))) return;

  if (await isOwnBackend(config)) return;

  let port = cloud + 2;

  while (!((await isPortFree(port)) && (await isPortFree(port + 1)))) port += 2;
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

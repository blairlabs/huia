/// <reference types="node" />
// `pnpm dev:real`: runs the app against real services (a cloud dev Convex
// deployment, WorkOS, Stripe, Resend) with secrets from Infisical. It syncs
// the Infisical /convex folder to the deployment, then runs `pnpm dev` with
// the /web folder injected, which selects cloud mode: no emulators, no
// emulator env. `pnpm env:sync` runs only the sync step.
//
// See scripts/lib/infisical.ts for the secrets layout. Secret values are
// never printed; only variable names are.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, convexTargetFor, syncConvexEnv } from "./lib/convex.ts";
import { emulatorServices, mergeEnv } from "./lib/devServices.ts";
import {
  CONVEX_FOLDER,
  InfisicalSetupError,
  WEB_FOLDER,
  assertInfisicalReady,
  infisicalRunCommand,
  readInfisicalFolder,
} from "./lib/infisical.ts";
import type { Ports } from "./lib/ports.ts";

const ENV_LOCAL = path.join(ROOT, ".env.local");
// `convex dev` writes the deployment it runs against into .env.local. Keep a
// copy so this checkout's zero-config local setup comes back afterwards, even
// after a crash (restored on the next run).
const ENV_LOCAL_BACKUP = path.join(ROOT, ".env.local.dev-real-backup");

// Every port reads as 0, so an emulator URL shows up as `…:0`.
const PLACEHOLDER_PORTS: Ports = new Proxy({}, { get: () => 0 });

type EnvField = "convexEnv" | "viteEnv";

/**
 * Names of values that would point real services at a local emulator: an
 * emulator-only URL variable, or a value equal to an emulator's fixed
 * credential. Empty when the values are safe to use.
 */
function emulatorValueNames(values: Record<string, string>, field: EnvField): string[] {
  const emulatorEnv = mergeEnv(emulatorServices, (s) => s[field]?.(PLACEHOLDER_PORTS));
  return Object.keys(values).filter((name) => {
    const emulatorValue = emulatorEnv[name];
    if (emulatorValue === undefined) return false;
    return emulatorValue.includes(":0") || values[name] === emulatorValue;
  });
}

function assertNoEmulatorValues(folder: string, values: Record<string, string>, field: EnvField) {
  const unsafe = emulatorValueNames(values, field);
  if (unsafe.length === 0) return;
  throw new InfisicalSetupError(
    `Infisical ${folder} holds local emulator values for ${unsafe.join(", ")}. ` +
      "Replace them with real credentials, or delete the emulator-only ones. Nothing was synced.",
  );
}

async function cloudTargetFromWeb() {
  const web = await readInfisicalFolder(WEB_FOLDER);
  assertNoEmulatorValues(WEB_FOLDER, web, "viteEnv");
  const target = convexTargetFor(web.CONVEX_DEPLOYMENT);
  if (target.kind !== "cloud") {
    throw new InfisicalSetupError(
      `Set CONVEX_DEPLOYMENT in Infisical ${WEB_FOLDER} to your cloud dev deployment ` +
        "(for example dev:happy-otter-123). dev:real never runs against a local backend.",
    );
  }
  return target;
}

async function syncConvexFolder() {
  const target = await cloudTargetFromWeb();
  const values = await readInfisicalFolder(CONVEX_FOLDER);
  assertNoEmulatorValues(CONVEX_FOLDER, values, "convexEnv");
  const changed = await syncConvexEnv(target, values);
  console.log(
    changed.length > 0
      ? `Set Convex env on ${target.deployment}: ${changed.join(", ")}`
      : `Convex env on ${target.deployment} is up to date.`,
  );
}

function restoreEnvLocal() {
  if (!existsSync(ENV_LOCAL_BACKUP)) return;
  writeFileSync(ENV_LOCAL, readFileSync(ENV_LOCAL_BACKUP));
  rmSync(ENV_LOCAL_BACKUP);
}

function spawnLauncher(): Promise<number> {
  const { command, args } = infisicalRunCommand(WEB_FOLDER, [
    process.execPath,
    path.join(ROOT, "scripts/dev.ts"),
  ]);
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: ROOT, stdio: "inherit" });
    // Ctrl+C reaches the whole foreground group; wait for the launcher to stop.
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => {});
    child.on("error", (err) => {
      console.error(err.message);
      resolve(1);
    });
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

async function runLauncher(): Promise<number> {
  restoreEnvLocal();
  if (existsSync(ENV_LOCAL)) writeFileSync(ENV_LOCAL_BACKUP, readFileSync(ENV_LOCAL));
  try {
    return await spawnLauncher();
  } finally {
    restoreEnvLocal();
  }
}

async function main() {
  const mode = process.argv[2];
  if (mode !== undefined && mode !== "sync") {
    console.error("Usage: node scripts/devReal.ts [sync]");
    process.exit(1);
  }
  await assertInfisicalReady();
  await syncConvexFolder();
  if (mode === "sync") return;
  process.exit(await runLauncher());
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

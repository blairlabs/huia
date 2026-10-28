/// <reference types="node" />
// `pnpm dev:real`: runs the app against real services (a cloud dev Convex
// deployment, Authentik, Stripe, Resend) with secrets from Infisical. It syncs
// the Infisical /convex folder to the deployment, then runs `pnpm dev` with
// the /web folder injected, which selects cloud mode: no emulators, no
// emulator env. `pnpm env:sync` runs only the sync step.
//
// See scripts/lib/infisical.ts for the secrets layout. Secret values are
// never printed; only variable names are.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { exitOnError } from "./lib/cli.ts";
import { ENV_LOCAL, ROOT, convexTargetFor, syncConvexEnv } from "./lib/convex.ts";
import { emulatorServices } from "./lib/devServices.ts";
import {
  CONVEX_FOLDER,
  InfisicalSetupError,
  WEB_FOLDER,
  assertInfisicalReady,
  infisicalRunCommand,
  readInfisicalFolder,
} from "./lib/infisical.ts";

// `convex dev` writes the deployment it runs against into .env.local. Keep a
// copy so this checkout's zero-config local setup comes back afterwards, even
// after a crash (restored on the next run). When .env.local did not exist,
// the absence marker tells the next run to delete the file this command created.
const ENV_LOCAL_BACKUP = path.join(ROOT, ".env.local.dev-real-backup");
const ENV_LOCAL_ABSENT = path.join(ROOT, ".env.local.dev-real-absent");

type EnvField = "vite" | "convex";

/**
 * Names of values that would point real services at a local emulator: a
 * variable an emulator owns outright, or one holding its exact credential.
 * Empty when the values are safe to use.
 */
function emulatorValueNames(values: Record<string, string>, field: EnvField): string[] {
  return Object.keys(values).filter((name) =>
    emulatorServices.some((service) => {
      const marker = service.emulatorEnv?.[field]?.[name];

      return marker === true || (marker !== undefined && values[name] === marker);
    }),
  );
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
  assertNoEmulatorValues(WEB_FOLDER, web, "vite");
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
  assertNoEmulatorValues(CONVEX_FOLDER, values, "convex");
  const changed = await syncConvexEnv(target, values);
  console.log(
    changed.length > 0
      ? `Set Convex env on ${target.deployment}: ${changed.join(", ")}`
      : `Convex env on ${target.deployment} is up to date.`,
  );
}

function restoreEnvLocal() {
  // A backup is the previous file contents and wins over the absence marker
  // if a crashed run left both.
  if (existsSync(ENV_LOCAL_BACKUP)) {
    writeFileSync(ENV_LOCAL, readFileSync(ENV_LOCAL_BACKUP));
    rmSync(ENV_LOCAL_BACKUP);

    if (existsSync(ENV_LOCAL_ABSENT)) rmSync(ENV_LOCAL_ABSENT);

    return;
  }

  if (!existsSync(ENV_LOCAL_ABSENT)) return;

  if (existsSync(ENV_LOCAL)) rmSync(ENV_LOCAL);
  rmSync(ENV_LOCAL_ABSENT);
}

function spawnLauncher(): Promise<number> {
  const { command, args } = infisicalRunCommand(WEB_FOLDER, [
    process.execPath,
    path.join(ROOT, "scripts/dev.ts"),
  ]);

  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: ROOT, stdio: "inherit" });

    // A listener replaces Node's default exit, which is what lets `finally`
    // restore `.env.local` after the launcher stops. Ctrl+C already reaches
    // the foreground group. SIGTERM is delivered only to this process, so
    // forward it or the launcher keeps running and the restore never runs.
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.on(signal, () => {
        if (child.exitCode !== null || child.signalCode !== null) return;

        try {
          child.kill(signal);
        } catch {
          // The launcher already exited.
        }
      });
    }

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
  else writeFileSync(ENV_LOCAL_ABSENT, "");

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

main().catch(exitOnError);

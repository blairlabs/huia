/// <reference types="node" />
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Data, Effect, Result } from "effect";
import { exitOnError } from "./lib/cli.ts";
import { ENV_LOCAL, ROOT, convexTargetFor } from "./lib/convex.ts";
import type { ConvexTarget } from "./lib/convex.ts";
import { ConvexCli, convexCliLayer } from "./lib/convexCli.ts";
import type { ConvexCommandError } from "./lib/convexCli.ts";
import { emulatorServices } from "./lib/devServices.ts";
import { errnoCode } from "./lib/errno.ts";
import {
  CONVEX_FOLDER,
  Infisical,
  InfisicalSetupError,
  WEB_FOLDER,
  infisicalLayer,
  infisicalRunCommand,
} from "./lib/infisical.ts";
import { runScriptEffect } from "./lib/runScriptEffect.ts";

const ENV_LOCAL_BACKUP = path.join(ROOT, ".env.local.dev-real-backup");
const ENV_LOCAL_ABSENT = path.join(ROOT, ".env.local.dev-real-absent");

type EnvField = "vite" | "convex";

type CloudTarget = Extract<ConvexTarget, { kind: "cloud" }>;

class EnvLocalError extends Data.TaggedError("EnvLocalError")<{
  readonly operation: "backUpEnvLocal" | "restoreEnvLocal";
  readonly reason: "FileSystemFailed";
  readonly path: string;
  readonly errorCode: string | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

function emulatorValueNames(values: Record<string, string>, field: EnvField): string[] {
  return Object.keys(values).filter((name) =>
    emulatorServices.some((service) => {
      const marker = service.emulatorEnv?.[field]?.[name];

      return marker === true || (marker !== undefined && values[name] === marker);
    }),
  );
}

function assertNoEmulatorValues(
  folder: string,
  values: Record<string, string>,
  field: EnvField,
): Result.Result<void, InfisicalSetupError> {
  const unsafe = emulatorValueNames(values, field);

  if (unsafe.length === 0) return Result.succeed(undefined);

  return Result.fail(
    new InfisicalSetupError({
      operation: "assertNoEmulatorValues",
      reason: "EmulatorValues",
      folder,
      message:
        `Infisical ${folder} holds local emulator values for ${unsafe.join(", ")}. ` +
        "Replace them with real credentials, or delete the emulator-only ones. Nothing was synced.",
    }),
  );
}

function readFolder(folder: string) {
  return runScriptEffect(
    Effect.flatMap(Infisical, (infisical) => infisical.readFolder(folder)).pipe(
      Effect.provide(infisicalLayer),
    ),
  );
}

async function cloudTargetFromWeb(): Promise<Result.Result<CloudTarget, InfisicalSetupError>> {
  const web = await readFolder(WEB_FOLDER);

  if (Result.isFailure(web)) return Result.fail(web.failure);
  const clean = assertNoEmulatorValues(WEB_FOLDER, web.success, "vite");

  if (Result.isFailure(clean)) return Result.fail(clean.failure);
  const target = convexTargetFor(web.success.CONVEX_DEPLOYMENT);

  if (target.kind !== "cloud") {
    return Result.fail(
      new InfisicalSetupError({
        operation: "cloudTargetFromWeb",
        reason: "CloudDeploymentUnset",
        folder: WEB_FOLDER,
        message:
          `Set CONVEX_DEPLOYMENT in Infisical ${WEB_FOLDER} to your cloud dev deployment ` +
          "(for example dev:happy-otter-123). dev:real never runs against a local backend.",
      }),
    );
  }

  return Result.succeed(target);
}

async function syncConvexFolder(): Promise<
  Result.Result<void, InfisicalSetupError | ConvexCommandError>
> {
  const target = await cloudTargetFromWeb();

  if (Result.isFailure(target)) return Result.fail(target.failure);
  const values = await readFolder(CONVEX_FOLDER);

  if (Result.isFailure(values)) return Result.fail(values.failure);
  const clean = assertNoEmulatorValues(CONVEX_FOLDER, values.success, "convex");

  if (Result.isFailure(clean)) return Result.fail(clean.failure);

  const changed = await runScriptEffect(
    Effect.flatMap(ConvexCli, (convex) => convex.syncEnv(target.success, values.success)).pipe(
      Effect.provide(convexCliLayer),
    ),
  );

  if (Result.isFailure(changed)) return Result.fail(changed.failure);
  console.log(
    changed.success.length > 0
      ? `Set Convex env on ${target.success.deployment}: ${changed.success.join(", ")}`
      : `Convex env on ${target.success.deployment} is up to date.`,
  );

  return Result.succeed(undefined);
}

function envLocalStep(
  operation: EnvLocalError["operation"],
  action: () => void,
): Result.Result<void, EnvLocalError> {
  try {
    action();

    return Result.succeed(undefined);
  } catch (cause) {
    const errorCode = errnoCode(cause);

    return Result.fail(
      new EnvLocalError({
        operation,
        reason: "FileSystemFailed",
        path: ENV_LOCAL,
        errorCode,
        message: `${ENV_LOCAL} could not be ${operation === "backUpEnvLocal" ? "backed up" : "restored"} (${errorCode ?? "unknown error"}). Fix the file permissions; a leftover .env.local.dev-real-* file is restored on the next run.`,
        cause,
      }),
    );
  }
}

function restoreEnvLocal(): Result.Result<void, EnvLocalError> {
  return envLocalStep("restoreEnvLocal", () => {
    if (existsSync(ENV_LOCAL_BACKUP)) {
      writeFileSync(ENV_LOCAL, readFileSync(ENV_LOCAL_BACKUP));
      rmSync(ENV_LOCAL_BACKUP);

      if (existsSync(ENV_LOCAL_ABSENT)) rmSync(ENV_LOCAL_ABSENT);

      return;
    }

    if (!existsSync(ENV_LOCAL_ABSENT)) return;

    if (existsSync(ENV_LOCAL)) rmSync(ENV_LOCAL);
    rmSync(ENV_LOCAL_ABSENT);
  });
}

function backUpEnvLocal(): Result.Result<void, EnvLocalError> {
  return envLocalStep("backUpEnvLocal", () => {
    if (existsSync(ENV_LOCAL)) writeFileSync(ENV_LOCAL_BACKUP, readFileSync(ENV_LOCAL));
    else writeFileSync(ENV_LOCAL_ABSENT, "");
  });
}

function spawnLauncher(): Promise<number> {
  const { command, args } = infisicalRunCommand(WEB_FOLDER, [
    process.execPath,
    path.join(ROOT, "scripts/dev.ts"),
  ]);

  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: ROOT, stdio: "inherit" });

    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.on(signal, () => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        child.kill(signal);
      });
    }

    child.on("error", (err) => {
      console.error(err.message);
      resolve(1);
    });
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

async function runLauncher(): Promise<Result.Result<number, EnvLocalError>> {
  const leftover = restoreEnvLocal();

  if (Result.isFailure(leftover)) return Result.fail(leftover.failure);
  const backedUp = backUpEnvLocal();

  if (Result.isFailure(backedUp)) return Result.fail(backedUp.failure);
  const code = await spawnLauncher();
  const restored = restoreEnvLocal();

  if (Result.isFailure(restored)) return Result.fail(restored.failure);

  return Result.succeed(code);
}

function reportFailure(error: { readonly message: string }): number {
  console.error(error.message);

  return 1;
}

async function main(): Promise<number> {
  const mode = process.argv[2];

  if (mode !== undefined && mode !== "sync") {
    console.error("Usage: node scripts/devReal.ts [sync]");

    return 1;
  }

  const ready = await runScriptEffect(
    Effect.flatMap(Infisical, (infisical) => infisical.assertReady).pipe(
      Effect.provide(infisicalLayer),
    ),
  );

  if (Result.isFailure(ready)) return reportFailure(ready.failure);
  const synced = await syncConvexFolder();

  if (Result.isFailure(synced)) return reportFailure(synced.failure);

  if (mode === "sync") return 0;
  const launched = await runLauncher();

  return Result.isFailure(launched) ? reportFailure(launched.failure) : launched.success;
}

main().then((code) => process.exit(code), exitOnError);

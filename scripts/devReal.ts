/// <reference types="node" />
import path from "node:path";
import { Console, Effect, Layer, Result } from "effect";
import { Command } from "effect/cli";
import { exitWith, exitWithRecordedCode, runCommandLine, runScript } from "./lib/cli.ts";
import { ROOT, convexTargetFor } from "./lib/convex.ts";
import { ConvexCli, convexCliLayer } from "./lib/convexCli.ts";
import { emulatorServices } from "./lib/devServices.ts";
import { backUpEnvLocal, restoreEnvLocal } from "./lib/envLocal.ts";
import {
  CONVEX_FOLDER,
  Infisical,
  InfisicalSetupError,
  WEB_FOLDER,
  infisicalLayer,
  infisicalRunCommand,
} from "./lib/infisical.ts";
import { runInForeground } from "./lib/runCommand.ts";

type EnvField = "vite" | "convex";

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

/**
 * Reads the secrets in `folder`.
 *
 * @returns The secrets, or `InfisicalSetupError` when they cannot be read or hold local emulator values.
 */
const readRealFolder = Effect.fnUntraced(function* (folder: string, field: EnvField) {
  const infisical = yield* Infisical;
  const values = yield* infisical.readFolder(folder);
  yield* Effect.fromResult(assertNoEmulatorValues(folder, values, field));

  return values;
});

const cloudTargetFromWeb = Effect.fnUntraced(function* () {
  const web = yield* readRealFolder(WEB_FOLDER, "vite");
  const target = convexTargetFor(web.CONVEX_DEPLOYMENT);

  if (target.kind !== "cloud") {
    return yield* new InfisicalSetupError({
      operation: "cloudTargetFromWeb",
      reason: "CloudDeploymentUnset",
      folder: WEB_FOLDER,
      message:
        `Set CONVEX_DEPLOYMENT in Infisical ${WEB_FOLDER} to your cloud dev deployment ` +
        "(for example dev:happy-otter-123). dev:real never runs against a local backend.",
    });
  }

  return target;
});

const syncConvexFolder = Effect.fnUntraced(function* () {
  const infisical = yield* Infisical;
  const convex = yield* ConvexCli;

  yield* infisical.assertReady;
  const target = yield* cloudTargetFromWeb();
  const changed = yield* convex.syncEnv(target, yield* readRealFolder(CONVEX_FOLDER, "convex"));

  yield* Console.log(
    changed.length > 0
      ? `Set Convex env on ${target.deployment}: ${changed.join(", ")}`
      : `Convex env on ${target.deployment} is up to date.`,
  );
});

/** Restores `.env.local` after the launcher, recording exit code `1` on failure because an interrupted script drops the failure itself. */
const restoreAfterLaunch = restoreEnvLocal().pipe(
  Effect.tapError(() =>
    Effect.sync(() => {
      process.exitCode = 1;
    }),
  ),
  Effect.catchTag("EnvLocalError", exitWith(1)),
);

const launchDev = Effect.fnUntraced(function* () {
  const { command, args } = infisicalRunCommand(WEB_FOLDER, [
    process.execPath,
    path.join(ROOT, "scripts/dev.ts"),
  ]);

  yield* restoreEnvLocal();
  yield* Effect.acquireUseRelease(
    backUpEnvLocal(),
    () => runInForeground(command, args, { cwd: ROOT }),
    () => restoreAfterLaunch,
  );
});

const sync = Command.make("sync", {}, () => syncConvexFolder()).pipe(
  Command.withDescription("Only copy the Infisical /convex secrets to the cloud deployment."),
);

const devReal = Command.make("dev-real", {}, () =>
  Effect.andThen(syncConvexFolder(), launchDev()),
).pipe(
  Command.withDescription("Run the dev loop against a cloud deployment with Infisical secrets."),
  Command.withSubcommands([sync]),
);

runScript(
  runCommandLine(devReal).pipe(
    Effect.provide(Layer.merge(infisicalLayer, convexCliLayer)),
    Effect.catchTags({
      InfisicalSetupError: exitWith(1),
      ConvexCommandError: exitWith(1),
      EnvLocalError: exitWith(1),
      CommandSpawnError: exitWith(1),
    }),
  ),
  { teardown: exitWithRecordedCode },
);

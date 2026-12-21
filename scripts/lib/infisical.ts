/// <reference types="node" />
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { Context, Data, Effect, FileSystem, Layer, Predicate, Result } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { parseJson } from "../../shared/json.ts";
import { ROOT } from "./convex.ts";
import { runCommand } from "./runCommand.ts";

const INFISICAL_ENV = "dev";

/** Infisical folder path holding web application development secrets. */
export const WEB_FOLDER = "/web";

/** Infisical folder path holding Convex backend development secrets. */
export const CONVEX_FOLDER = "/convex";
const CONFIG_FILE = path.join(ROOT, ".infisical.json");
const INFISICAL_BIN = "infisical";

/** Failure returned when Infisical setup fails or exported secrets are unsuitable for cloud development. */
export class InfisicalSetupError extends Data.TaggedError("InfisicalSetupError")<{
  readonly operation:
    | "assertInfisicalReady"
    | "readInfisicalFolder"
    | "assertNoEmulatorValues"
    | "cloudTargetFromWeb";
  readonly reason:
    | "CliMissing"
    | "CliSpawnFailed"
    | "NotLinked"
    | "ExportFailed"
    | "InvalidExport"
    | "EmulatorValues"
    | "CloudDeploymentUnset";
  readonly folder?: string;
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** The Infisical CLI, reading this checkout's linked project. */
export interface IInfisical {
  /**
   * Verifies that the CLI is installed and `.infisical.json` exists in the repo root.
   *
   * @returns Nothing when ready, or `InfisicalSetupError` when the CLI cannot be run or the checkout is not linked to a project.
   */
  readonly assertReady: Effect.Effect<void, InfisicalSetupError>;

  /**
   * Exports string secret pairs from a `dev` folder, ignoring non-string entries.
   *
   * @returns The secrets, or `InfisicalSetupError` when the CLI cannot run, exits non-zero, or prints something other than a JSON array. The error never holds the exported secrets.
   */
  readonly readFolder: (
    folder: string,
  ) => Effect.Effect<Record<string, string>, InfisicalSetupError>;
}

/** Effect service wrapping the Infisical CLI for scripts. */
export class Infisical extends Context.Service<Infisical, IInfisical>()("huia/scripts/Infisical") {}

function infisicalExportArgs(folder: string): string[] {
  return ["export", `--env=${INFISICAL_ENV}`, `--path=${folder}`, "--format=json", "--silent"];
}

/**
 * Parses the CLI's JSON export of `folder`.
 *
 * @returns The secrets, or `InfisicalSetupError` when `stdout` is not a JSON array. It has no cause, because the message of a JSON parse error quotes the secrets in `stdout`.
 */
function parseInfisicalExport(
  folder: string,
  stdout: string,
): Result.Result<Record<string, string>, InfisicalSetupError> {
  const parsed = parseJson(stdout);

  if (Result.isFailure(parsed) || !Array.isArray(parsed.success)) {
    return Result.fail(
      new InfisicalSetupError({
        operation: "readInfisicalFolder",
        reason: "InvalidExport",
        folder,
        message: `Infisical exported ${folder} (${INFISICAL_ENV}) in an unexpected format. Expected a JSON array of secrets; update the Infisical CLI and retry.`,
      }),
    );
  }

  const rows = parsed.success.filter(
    (row): row is { key: string; value: string } =>
      Predicate.isObject(row) && Predicate.isString(row.key) && Predicate.isString(row.value),
  );

  return Result.succeed(Object.fromEntries(rows.map(({ key, value }) => [key, value])));
}

/** Builds the `Infisical` service that runs `infisical` as a child process in the repo root. */
export const makeInfisical = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const infisical = (args: readonly string[]) =>
    runCommand(INFISICAL_BIN, args, { cwd: ROOT }).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    );

  return Infisical.of({
    assertReady: Effect.gen(function* () {
      yield* infisical(["--version"]).pipe(
        Effect.catchTag("CommandSpawnError", (cause) => {
          const missing = cause.reason === "MissingExecutable";

          return Effect.fail(
            new InfisicalSetupError({
              operation: "assertInfisicalReady",
              reason: missing ? "CliMissing" : "CliSpawnFailed",
              message: missing
                ? "The Infisical CLI is not installed. Enter the Nix shell (`nix develop`, or direnv), " +
                  "or install it from https://infisical.com/docs/cli/overview."
                : `The Infisical CLI could not be started: ${cause.message}`,
              cause,
            }),
          );
        }),
      );

      if (!(yield* Effect.orElseSucceed(fs.exists(CONFIG_FILE), () => false))) {
        return yield* new InfisicalSetupError({
          operation: "assertInfisicalReady",
          reason: "NotLinked",
          message:
            "This checkout is not linked to an Infisical project. Run `infisical login`, then " +
            "`infisical init` in the repo root and commit the .infisical.json it writes.",
        });
      }
    }).pipe(Effect.withSpan("Infisical.assertReady")),
    readFolder: Effect.fn("Infisical.readFolder")(function* (folder) {
      const { code, stderr, stdout } = yield* infisical(infisicalExportArgs(folder)).pipe(
        Effect.catchTag("CommandSpawnError", (cause) =>
          Effect.fail(
            new InfisicalSetupError({
              operation: "readInfisicalFolder",
              reason: "CliSpawnFailed",
              folder,
              message: `Could not read Infisical secrets from ${folder} (${INFISICAL_ENV}): ${cause.message}`,
              cause,
            }),
          ),
        ),
      );

      if (code !== 0) {
        const reason = stderr.trim().split("\n").at(-1) ?? "";

        return yield* new InfisicalSetupError({
          operation: "readInfisicalFolder",
          reason: "ExportFailed",
          folder,
          message:
            `Could not read Infisical secrets from ${folder} (${INFISICAL_ENV}): ${reason}\n` +
            "If you are not logged in, run `infisical login`. Check the folder exists in the project.",
        });
      }

      return yield* Effect.fromResult(parseInfisicalExport(folder, stdout));
    }),
  });
});

/** `Infisical` Layer built by `makeInfisical`; it needs a `ChildProcessSpawner` and `FileSystem`. */
export const infisicalLayerWithoutDependencies = Layer.effect(Infisical, makeInfisical);

/** Production `Infisical` Layer that spawns processes with Node. */
export const infisicalLayer = infisicalLayerWithoutDependencies.pipe(
  Layer.provide(NodeServices.layer),
);

/** `Infisical` Layer for a linked checkout whose folders hold no secrets. */
export const infisicalTestLayer = Layer.succeed(Infisical, {
  assertReady: Effect.void,
  readFolder: () => Effect.succeed({}),
});

/** Build the `infisical run` command and argument list to execute `command` with secrets from `folder` in `dev`. */
export function infisicalRunCommand(folder: string, command: readonly string[]) {
  return {
    command: INFISICAL_BIN,
    args: ["run", `--env=${INFISICAL_ENV}`, `--path=${folder}`, "--silent", "--", ...command],
  };
}

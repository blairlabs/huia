/// <reference types="node" />
import { existsSync } from "node:fs";
import path from "node:path";
import { Data, Predicate, Result } from "effect";
import { parseJson } from "../../shared/json.ts";
import { ROOT } from "./convex.ts";
import { runCommand } from "./runCommand.ts";
import type { CommandResult, CommandSpawnError } from "./runCommand.ts";
import { runScriptEffect } from "./runScriptEffect.ts";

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

function runInfisical(
  args: readonly string[],
): Promise<Result.Result<CommandResult, CommandSpawnError>> {
  return runScriptEffect(runCommand(INFISICAL_BIN, args, { cwd: ROOT }));
}

/**
 * Verify that the Infisical CLI is installed and `.infisical.json` exists in the repo root.
 *
 * @returns `undefined` when ready, or `InfisicalSetupError` when the CLI cannot be run or the checkout is not linked to a project.
 */
export async function assertInfisicalReady(): Promise<Result.Result<void, InfisicalSetupError>> {
  const version = await runInfisical(["--version"]);

  if (Result.isFailure(version)) {
    const missing = version.failure.reason === "MissingExecutable";

    return Result.fail(
      new InfisicalSetupError({
        operation: "assertInfisicalReady",
        reason: missing ? "CliMissing" : "CliSpawnFailed",
        message: missing
          ? "The Infisical CLI is not installed. Enter the Nix shell (`nix develop`, or direnv), " +
            "or install it from https://infisical.com/docs/cli/overview."
          : `The Infisical CLI could not be started: ${version.failure.message}`,
        cause: version.failure,
      }),
    );
  }

  if (!existsSync(CONFIG_FILE)) {
    return Result.fail(
      new InfisicalSetupError({
        operation: "assertInfisicalReady",
        reason: "NotLinked",
        message:
          "This checkout is not linked to an Infisical project. Run `infisical login`, then " +
          "`infisical init` in the repo root and commit the .infisical.json it writes.",
      }),
    );
  }

  return Result.succeed(undefined);
}

/**
 * Export string secret pairs from an Infisical `dev` folder, ignoring non-string entries.
 *
 * @returns The secrets, or `InfisicalSetupError` when the CLI cannot run, exits non-zero, or prints something other than a JSON array.
 */
export async function readInfisicalFolder(
  folder: string,
): Promise<Result.Result<Record<string, string>, InfisicalSetupError>> {
  const result = await runInfisical(infisicalExportArgs(folder));

  if (Result.isFailure(result)) {
    return Result.fail(
      new InfisicalSetupError({
        operation: "readInfisicalFolder",
        reason: "CliSpawnFailed",
        folder,
        message: `Could not read Infisical secrets from ${folder} (${INFISICAL_ENV}): ${result.failure.message}`,
        cause: result.failure,
      }),
    );
  }

  if (result.success.code !== 0) {
    const reason = result.success.stderr.trim().split("\n").at(-1) ?? "";

    return Result.fail(
      new InfisicalSetupError({
        operation: "readInfisicalFolder",
        reason: "ExportFailed",
        folder,
        message:
          `Could not read Infisical secrets from ${folder} (${INFISICAL_ENV}): ${reason}\n` +
          "If you are not logged in, run `infisical login`. Check the folder exists in the project.",
      }),
    );
  }

  return parseInfisicalExport(folder, result.success.stdout);
}

function infisicalExportArgs(folder: string): string[] {
  return ["export", `--env=${INFISICAL_ENV}`, `--path=${folder}`, "--format=json", "--silent"];
}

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
        cause: Result.isFailure(parsed) ? parsed.failure : undefined,
      }),
    );
  }

  const rows = parsed.success.filter(
    (row): row is { key: string; value: string } =>
      Predicate.isObject(row) && Predicate.isString(row.key) && Predicate.isString(row.value),
  );

  return Result.succeed(Object.fromEntries(rows.map(({ key, value }) => [key, value])));
}

/** Build the `infisical run` command and argument list to execute `command` with secrets from `folder` in `dev`. */
export function infisicalRunCommand(folder: string, command: readonly string[]) {
  return {
    command: INFISICAL_BIN,
    args: ["run", `--env=${INFISICAL_ENV}`, `--path=${folder}`, "--silent", "--", ...command],
  };
}

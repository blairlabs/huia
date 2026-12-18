/// <reference types="node" />
import { existsSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./convex.ts";
import { isRecord, isString, parseJson } from "./json.ts";
import { runCommand, type CommandResult } from "./runCommand.ts";

const INFISICAL_ENV = "dev";

/** Infisical folder path holding web application development secrets. */
export const WEB_FOLDER = "/web";

/** Infisical folder path holding Convex backend development secrets. */
export const CONVEX_FOLDER = "/convex";
const CONFIG_FILE = path.join(ROOT, ".infisical.json");
const INFISICAL_BIN = "infisical";

/** Error raised when Infisical setup fails or exported secrets are unsuitable for cloud development. */
export class InfisicalSetupError extends Error {}

function runInfisical(args: readonly string[]): Promise<CommandResult> {
  return runCommand(INFISICAL_BIN, args, { cwd: ROOT });
}

/** Verify that the Infisical CLI is installed and `.infisical.json` exists in the repo root, failing with `InfisicalSetupError` otherwise. */
export async function assertInfisicalReady(): Promise<void> {
  const version = await runInfisical(["--version"]);

  if (version.missing) {
    throw new InfisicalSetupError(
      "The Infisical CLI is not installed. Enter the Nix shell (`nix develop`, or direnv), " +
        "or install it from https://infisical.com/docs/cli/overview.",
    );
  }

  if (!existsSync(CONFIG_FILE)) {
    throw new InfisicalSetupError(
      "This checkout is not linked to an Infisical project. Run `infisical login`, then " +
        "`infisical init` in the repo root and commit the .infisical.json it writes.",
    );
  }
}

/** Export string secret pairs from an Infisical `dev` folder, ignoring non-string entries and failing with `InfisicalSetupError` on non-zero exit. */
export async function readInfisicalFolder(folder: string): Promise<Record<string, string>> {
  const result = await runInfisical(infisicalExportArgs(folder));

  if (result.code !== 0) {
    const reason = result.stderr.trim().split("\n").at(-1) ?? "";
    throw new InfisicalSetupError(
      `Could not read Infisical secrets from ${folder} (${INFISICAL_ENV}): ${reason}\n` +
        "If you are not logged in, run `infisical login`. Check the folder exists in the project.",
    );
  }

  return parseInfisicalExport(result.stdout);
}

function infisicalExportArgs(folder: string): string[] {
  return ["export", `--env=${INFISICAL_ENV}`, `--path=${folder}`, "--format=json", "--silent"];
}

function parseInfisicalExport(stdout: string): Record<string, string> {
  const parsed = parseJson(stdout);

  if (!Array.isArray(parsed)) return {};

  const rows = parsed.filter(
    (row): row is { key: string; value: string } =>
      isRecord(row) && isString(row.key) && isString(row.value),
  );

  return Object.fromEntries(rows.map(({ key, value }) => [key, value]));
}

/** Build the `infisical run` command and argument list to execute `command` with secrets from `folder` in `dev`. */
export function infisicalRunCommand(folder: string, command: readonly string[]) {
  return {
    command: INFISICAL_BIN,
    args: ["run", `--env=${INFISICAL_ENV}`, `--path=${folder}`, "--silent", "--", ...command],
  };
}

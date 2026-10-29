/// <reference types="node" />
import { existsSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./convex.ts";
import { isRecord, isString, parseJson } from "./json.ts";
import { runCommand, type CommandResult } from "./runCommand.ts";

const INFISICAL_ENV = "dev";
export const WEB_FOLDER = "/web";
export const CONVEX_FOLDER = "/convex";
const CONFIG_FILE = path.join(ROOT, ".infisical.json");
const INFISICAL_BIN = "infisical";

export class InfisicalSetupError extends Error {}

function runInfisical(args: readonly string[]): Promise<CommandResult> {
  return runCommand(INFISICAL_BIN, args, { cwd: ROOT });
}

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
        "`infisical init` in the repo root and commit the .infisical.json it writes. " +
        "See README.md, Real integrations.",
    );
  }
}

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

export function infisicalRunCommand(folder: string, command: readonly string[]) {
  return {
    command: INFISICAL_BIN,
    args: ["run", `--env=${INFISICAL_ENV}`, `--path=${folder}`, "--silent", "--", ...command],
  };
}

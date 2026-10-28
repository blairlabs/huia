/// <reference types="node" />
// Secrets for `pnpm dev:real` come from Infisical (https://infisical.com).
// The project is linked by `infisical init`, which writes .infisical.json
// (safe to commit: it holds the project id, no secrets). Secrets live in the
// `dev` environment, in two folders:
//   /web     Vite and server-function env, injected into the launcher
//   /convex  Convex deployment env, synced with `convex env set`
import { existsSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./convex.ts";
import { isRecord, parseJson } from "./json.ts";
import { runCommand, type CommandResult } from "./runCommand.ts";

const INFISICAL_ENV = "dev";
export const WEB_FOLDER = "/web";
export const CONVEX_FOLDER = "/convex";
const CONFIG_FILE = path.join(ROOT, ".infisical.json");
const INFISICAL_BIN = "infisical";

/** A setup problem with a message that says how to fix it. */
export class InfisicalSetupError extends Error {}

function runInfisical(args: readonly string[]): Promise<CommandResult> {
  return runCommand(INFISICAL_BIN, args, { cwd: ROOT });
}

/** Fails with a fix-it message unless the CLI is installed and the project linked. */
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

/**
 * Reads every secret in `folder` of the dev environment. Values stay in
 * memory: nothing here prints them, and errors carry only Infisical's message.
 */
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

/** `infisical export --format=json` prints `[{ "key": …, "value": … }, …]`. */
function parseInfisicalExport(stdout: string): Record<string, string> {
  const parsed = parseJson(stdout);
  if (!Array.isArray(parsed)) return {};
  const rows = parsed.filter(
    (row): row is { key: string; value: string } =>
      isRecord(row) && typeof row.key === "string" && typeof row.value === "string",
  );
  return Object.fromEntries(rows.map(({ key, value }) => [key, value]));
}

/** The command that runs `command` with the secrets in `folder` as env. */
export function infisicalRunCommand(
  folder: string,
  command: readonly string[],
): { command: string; args: string[] } {
  return {
    command: INFISICAL_BIN,
    args: ["run", `--env=${INFISICAL_ENV}`, `--path=${folder}`, "--silent", "--", ...command],
  };
}

/// <reference types="node" />
// Secrets for `pnpm dev:real` come from Infisical (https://infisical.com).
// The project is linked by `infisical init`, which writes .infisical.json
// (safe to commit: it holds the project id, no secrets). Secrets live in the
// `dev` environment, in two folders:
//   /web     Vite and server-function env, injected into the launcher
//   /convex  Convex deployment env, synced with `convex env set`
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./convex.ts";

const INFISICAL_ENV = "dev";
export const WEB_FOLDER = "/web";
export const CONVEX_FOLDER = "/convex";
const CONFIG_FILE = path.join(ROOT, ".infisical.json");
const INFISICAL_BIN = "infisical";

/** A setup problem with a message that says how to fix it. */
export class InfisicalSetupError extends Error {}

type Result = { code: number | null; stdout: string; stderr: string; missing: boolean };

function runInfisical(args: readonly string[]): Promise<Result> {
  return new Promise((resolve) => {
    const child = spawn(INFISICAL_BIN, args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk));
    child.on("error", (err: NodeJS.ErrnoException) =>
      resolve({ code: null, stdout, stderr: err.message, missing: err.code === "ENOENT" }),
    );
    child.on("exit", (code) => resolve({ code, stdout, stderr, missing: false }));
  });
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
  const rows = JSON.parse(stdout) as { key: string; value: string }[];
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

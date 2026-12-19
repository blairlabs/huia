/// <reference types="node" />
import path from "node:path";
import { Result } from "effect";
import { z } from "zod";
import { formatDotenvValue, type EnvChanges } from "./dotenv.ts";
import type { CommandError, DotenvValueError } from "./errors.ts";
import { APP_DIR } from "./paths.ts";
import { run, runChecked, type RunOptions } from "./run.ts";

const CONVEX_BIN = path.join(APP_DIR, "node_modules/.bin/convex");

/**
 * Runs the local Convex CLI in `APP_DIR` with the given arguments and process options.
 *
 * @returns The captured output and exit code, or `CommandSpawnError` when the CLI cannot start.
 */
export function convex(args: readonly string[], options: RunOptions = {}) {
  return run(CONVEX_BIN, args, { cwd: APP_DIR, ...options });
}

function withKey(deployKey: string, options: RunOptions = {}): RunOptions {
  return { ...options, cwd: APP_DIR, env: { ...options.env, CONVEX_DEPLOY_KEY: deployKey } };
}

/**
 * Deploys Convex backend functions and schema using `deployKey`, skipping typecheck and codegen.
 *
 * @returns Nothing on success, or `CommandError` when `convex deploy` cannot run or fails.
 */
export async function deployBackend(deployKey: string): Promise<Result.Result<void, CommandError>> {
  const deployed = await runChecked(
    CONVEX_BIN,
    ["deploy", "--typecheck", "disable", "--codegen", "disable"],
    withKey(deployKey),
  );

  return Result.map(deployed, () => undefined);
}

/**
 * Sets each defined entry in `values` on the Convex deployment, skipping `undefined` values.
 *
 * @returns Nothing on success, `DotenvValueError` when a value cannot be formatted for the Convex CLI, or `CommandError` when `convex env set` cannot run or fails.
 */
export async function setConvexEnv(
  deployKey: string,
  values: EnvChanges,
): Promise<Result.Result<void, CommandError | DotenvValueError>> {
  const lines = Result.all(
    Object.entries(values).flatMap(([name, value]) =>
      value === undefined
        ? []
        : [Result.map(formatDotenvValue(value), (formatted) => `${name}=${formatted}`)],
    ),
  );

  if (Result.isFailure(lines)) return Result.fail(lines.failure);

  const set = await runChecked(
    CONVEX_BIN,
    ["env", "set", "--force"],
    withKey(deployKey, { input: `${lines.success.join("\n")}\n`, capture: true }),
  );

  return Result.map(set, () => undefined);
}

/**
 * Reads the trimmed value of environment variable `name` from the Convex deployment.
 *
 * @returns The trimmed value, or `CommandError` when `convex env get` cannot run or fails.
 */
export async function readConvexEnv(
  deployKey: string,
  name: string,
): Promise<Result.Result<string, CommandError>> {
  const result = await runChecked(
    CONVEX_BIN,
    ["env", "get", name],
    withKey(deployKey, { capture: true }),
  );

  return Result.map(result, ({ stdout }) => stdout.trim());
}

const urlsSchema = z.object({ cloudUrl: z.url(), siteUrl: z.url() });

const jwksSchema = z
  .array(z.looseObject({ id: z.string(), publicKey: z.string(), privateKey: z.string() }))
  .min(1);

/**
 * Queries `setup:deploymentUrls` on the Convex deployment for its cloud and site URLs.
 *
 * @returns The cloud and site URLs, or `CommandError` when `convex run` cannot run or fails.
 * @throws {SyntaxError} When the command output is not JSON.
 * @throws {z.ZodError} When the output is not the expected cloud and site URLs.
 */
export async function readDeploymentUrls(deployKey: string) {
  const result = await runChecked(
    CONVEX_BIN,
    ["run", "setup:deploymentUrls"],
    withKey(deployKey, { capture: true }),
  );

  return Result.map(result, ({ stdout }) => urlsSchema.parse(JSON.parse(stdout)));
}

/**
 * Fetches and JSON-serialises the non-empty JWKS array from `auth:getLatestJwks`.
 *
 * @returns The serialised JWKS, or `CommandError` when `convex run` cannot run or fails.
 * @throws {SyntaxError} When the command output is not JSON.
 * @throws {z.ZodError} When the output is not a non-empty JWKS array.
 */
export async function readLatestJwks(
  deployKey: string,
): Promise<Result.Result<string, CommandError>> {
  const result = await runChecked(
    CONVEX_BIN,
    ["run", "auth:getLatestJwks"],
    withKey(deployKey, { capture: true }),
  );

  return Result.map(result, ({ stdout }) => JSON.stringify(jwksSchema.parse(JSON.parse(stdout))));
}

const actionResponseSchema = z.union([
  z.object({ status: z.literal("success") }),
  z.object({ status: z.literal("error"), errorMessage: z.string(), errorData: z.unknown() }),
]);

/** Invokes a Convex action at `functionPath` on `cloudUrl` with deploy-key authorisation. */
export async function runAdminAction(
  cloudUrl: string,
  deployKey: string,
  functionPath: string,
  args: Partial<Record<string, string>>,
): Promise<void> {
  const response = await fetch(new URL("/api/action", cloudUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Convex ${deployKey}` },
    body: JSON.stringify({ path: functionPath, args, format: "json" }),
  });

  const parsed = actionResponseSchema.safeParse(await response.json());

  if (!parsed.success) throw new Error(`Convex returned ${response.status} for ${functionPath}`);

  if (parsed.data.status === "error") {
    const userMessage = z.string().safeParse(parsed.data.errorData);
    throw new Error(userMessage.success ? userMessage.data : parsed.data.errorMessage);
  }
}

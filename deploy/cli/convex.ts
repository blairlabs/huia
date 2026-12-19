/// <reference types="node" />
import path from "node:path";
import { Result } from "effect";
import { z } from "zod";
import { formatDotenvValue, type EnvChanges } from "./dotenv.ts";
import type { DotenvValueError } from "./errors.ts";
import { APP_DIR } from "./paths.ts";
import { run, runOrThrow, type RunOptions } from "./run.ts";

const CONVEX_BIN = path.join(APP_DIR, "node_modules/.bin/convex");

/** Runs the local Convex CLI in `APP_DIR` with the given arguments and process options. */
export function convex(args: readonly string[], options: RunOptions = {}) {
  return run(CONVEX_BIN, args, { cwd: APP_DIR, ...options });
}

function withKey(deployKey: string, options: RunOptions = {}): RunOptions {
  return { ...options, cwd: APP_DIR, env: { ...options.env, CONVEX_DEPLOY_KEY: deployKey } };
}

/** Deploys Convex backend functions and schema using `deployKey`, skipping typecheck and codegen. */
export async function deployBackend(deployKey: string): Promise<void> {
  await runOrThrow(
    CONVEX_BIN,
    ["deploy", "--typecheck", "disable", "--codegen", "disable"],
    withKey(deployKey),
  );
}

/**
 * Sets each defined entry in `values` on the Convex deployment, skipping `undefined` values.
 *
 * @returns Nothing on success, or `DotenvValueError` when a value cannot be formatted for the Convex CLI.
 */
export async function setConvexEnv(
  deployKey: string,
  values: EnvChanges,
): Promise<Result.Result<void, DotenvValueError>> {
  const lines = Result.all(
    Object.entries(values).flatMap(([name, value]) =>
      value === undefined
        ? []
        : [Result.map(formatDotenvValue(value), (formatted) => `${name}=${formatted}`)],
    ),
  );

  if (Result.isFailure(lines)) return Result.fail(lines.failure);

  await runOrThrow(
    CONVEX_BIN,
    ["env", "set", "--force"],
    withKey(deployKey, { input: `${lines.success.join("\n")}\n`, capture: true }),
  );

  return Result.void;
}

/** Reads the trimmed value of environment variable `name` from the Convex deployment. */
export async function readConvexEnv(deployKey: string, name: string): Promise<string> {
  const result = await runOrThrow(
    CONVEX_BIN,
    ["env", "get", name],
    withKey(deployKey, { capture: true }),
  );

  return result.stdout.trim();
}

const urlsSchema = z.object({ cloudUrl: z.url(), siteUrl: z.url() });

const jwksSchema = z
  .array(z.looseObject({ id: z.string(), publicKey: z.string(), privateKey: z.string() }))
  .min(1);

/** Queries `setup:deploymentUrls` on the Convex deployment for its cloud and site URLs. */
export async function readDeploymentUrls(deployKey: string) {
  const result = await runOrThrow(
    CONVEX_BIN,
    ["run", "setup:deploymentUrls"],
    withKey(deployKey, { capture: true }),
  );

  return urlsSchema.parse(JSON.parse(result.stdout));
}

/** Fetches and JSON-serialises the non-empty JWKS array from `auth:getLatestJwks`. */
export async function readLatestJwks(deployKey: string): Promise<string> {
  const result = await runOrThrow(
    CONVEX_BIN,
    ["run", "auth:getLatestJwks"],
    withKey(deployKey, { capture: true }),
  );

  return JSON.stringify(jwksSchema.parse(JSON.parse(result.stdout)));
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

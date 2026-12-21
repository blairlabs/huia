/// <reference types="node" />
import path from "node:path";
import { Result } from "effect";
import { z } from "zod";
import { formatDotenvValue } from "./dotenv.ts";
import type { EnvChanges } from "./dotenv.ts";
import { ConvexActionError } from "./errors.ts";
import type {
  CommandError,
  CommandOutputError,
  DotenvValueError,
  HttpRequestError,
} from "./errors.ts";
import { fetchJson } from "./http.ts";
import { APP_DIR } from "./paths.ts";
import { parseCommandOutput, run, runChecked } from "./run.ts";
import type { RunOptions } from "./run.ts";
import { liftAsyncResult } from "./lift.ts";

const CONVEX_BIN = path.join(APP_DIR, "node_modules/.bin/convex");

function convexResult(args: readonly string[], options: RunOptions = {}) {
  return run(CONVEX_BIN, args, { cwd: APP_DIR, ...options });
}

function withKey(deployKey: string, options: RunOptions = {}): RunOptions {
  return { ...options, cwd: APP_DIR, env: { ...options.env, CONVEX_DEPLOY_KEY: deployKey } };
}

async function deployBackendResult(deployKey: string): Promise<Result.Result<void, CommandError>> {
  const deployed = await runChecked(
    CONVEX_BIN,
    ["deploy", "--typecheck", "disable", "--codegen", "disable"],
    withKey(deployKey),
  );

  return Result.map(deployed, () => undefined);
}

async function setConvexEnvResult(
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

async function readConvexEnvResult(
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

const BACKEND_HINT = "Check that the backend is up to date, then run the command again.";

const urlsSchema = z.object({ cloudUrl: z.url(), siteUrl: z.url() });

const jwksSchema = z
  .array(z.looseObject({ id: z.string(), publicKey: z.string(), privateKey: z.string() }))
  .min(1);

async function readDeploymentUrlsResult(
  deployKey: string,
): Promise<Result.Result<z.infer<typeof urlsSchema>, CommandError | CommandOutputError>> {
  const result = await runChecked(
    CONVEX_BIN,
    ["run", "setup:deploymentUrls"],
    withKey(deployKey, { capture: true }),
  );

  return Result.flatMap(result, ({ stdout }) =>
    parseCommandOutput(
      "readDeploymentUrls",
      "convex run setup:deploymentUrls",
      stdout,
      urlsSchema,
      BACKEND_HINT,
    ),
  );
}

async function readLatestJwksResult(
  deployKey: string,
): Promise<Result.Result<string, CommandError | CommandOutputError>> {
  const result = await runChecked(
    CONVEX_BIN,
    ["run", "auth:getLatestJwks"],
    withKey(deployKey, { capture: true }),
  );

  return Result.flatMap(result, ({ stdout }) =>
    Result.map(
      parseCommandOutput(
        "readLatestJwks",
        "convex run auth:getLatestJwks",
        stdout,
        jwksSchema,
        BACKEND_HINT,
      ),
      (jwks) => JSON.stringify(jwks),
    ),
  );
}

const actionResponseSchema = z.union([
  z.object({ status: z.literal("success") }),
  z.object({ status: z.literal("error"), errorMessage: z.string(), errorData: z.unknown() }),
]);

async function runAdminActionResult(
  cloudUrl: string,
  deployKey: string,
  functionPath: string,
  args: Partial<Record<string, string>>,
): Promise<Result.Result<void, ConvexActionError | HttpRequestError>> {
  if (!URL.canParse("/api/action", cloudUrl)) {
    return Result.fail(
      new ConvexActionError({
        operation: "runAdminAction",
        reason: "InvalidUrl",
        functionPath,
        message: `CONVEX_URL is not a valid URL, so ${functionPath} cannot run. Run huia setup backend to save it again.`,
      }),
    );
  }

  const response = await fetchJson(new URL("/api/action", cloudUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Convex ${deployKey}` },
    body: JSON.stringify({ path: functionPath, args, format: "json" }),
  });

  if (Result.isFailure(response)) return Result.fail(response.failure);

  const parsed = actionResponseSchema.safeParse(response.success.body);

  if (!parsed.success) {
    return Result.fail(
      new ConvexActionError({
        operation: "runAdminAction",
        reason: "UnexpectedResponse",
        functionPath,
        message: `Convex returned ${response.success.status} for ${functionPath}. Check that the backend is deployed, then try again.`,
      }),
    );
  }

  if (parsed.data.status === "success") return Result.void;

  const userMessage = z.string().safeParse(parsed.data.errorData);

  return Result.fail(
    new ConvexActionError({
      operation: "runAdminAction",
      reason: userMessage.success ? "Rejected" : "Failed",
      functionPath,
      message: userMessage.success
        ? userMessage.data
        : `${parsed.data.errorMessage.replace(/\.+$/, "")}. Check the Convex logs for ${functionPath}, then run the command again.`,
    }),
  );
}

/**
 * Runs the local Convex CLI in `APP_DIR` with the given arguments and process options.
 *
 * @returns The captured output and exit code, or `CommandSpawnError` when the CLI cannot start.
 */
export const convex = liftAsyncResult(convexResult);

/**
 * Deploys Convex backend functions and schema using `deployKey`, skipping typecheck and codegen.
 *
 * @returns Nothing on success, or `CommandError` when `convex deploy` cannot run or fails.
 */
export const deployBackend = liftAsyncResult(deployBackendResult);

/**
 * Sets each defined entry in `values` on the Convex deployment, skipping `undefined` values.
 *
 * @returns Nothing on success, `DotenvValueError` when a value cannot be formatted for the Convex CLI, or `CommandError` when `convex env set` cannot run or fails.
 */
export const setConvexEnv = liftAsyncResult(setConvexEnvResult);

/**
 * Reads the trimmed value of environment variable `name` from the Convex deployment.
 *
 * @returns The trimmed value, or `CommandError` when `convex env get` cannot run or fails.
 */
export const readConvexEnv = liftAsyncResult(readConvexEnvResult);

/**
 * Queries `setup:deploymentUrls` on the Convex deployment for its cloud and site URLs.
 *
 * @returns The cloud and site URLs, `CommandError` when `convex run` cannot run or fails, or `CommandOutputError` when its output is not the expected JSON.
 */
export const readDeploymentUrls = liftAsyncResult(readDeploymentUrlsResult);

/**
 * Fetches and JSON-serialises the non-empty JWKS array from `auth:getLatestJwks`.
 *
 * @returns The serialised JWKS, `CommandError` when `convex run` cannot run or fails, or `CommandOutputError` when its output is not a non-empty JWKS array.
 */
export const readLatestJwks = liftAsyncResult(readLatestJwksResult);

/**
 * Invokes a Convex action at `functionPath` on `cloudUrl` with deploy-key authorisation.
 *
 * @returns Nothing on success, `ConvexActionError` when the URL is invalid, Convex answers unexpectedly, or the action fails (`Rejected` when it returned a message for the user), or `HttpRequestError` when Convex cannot be reached.
 */
export const runAdminAction = liftAsyncResult(runAdminActionResult);

/// <reference types="node" />
import { existsSync } from "node:fs";
import path from "node:path";
import { Result } from "effect";
import type { CommandError, FileAccessError } from "./errors.ts";
import { copyTextFile, createDirectory, removeDirectory } from "./files.ts";
import { HUIA_ROOT, IMAGE, SERVICES, TEMPLATE_DIR, serviceDir } from "./paths.ts";
import type { Service } from "./paths.ts";
import { imageOf } from "./release.ts";
import type { Release } from "./release.ts";
import { run, runChecked } from "./run.ts";
import type { RunResult } from "./run.ts";
import { liftAsyncResult, liftResult } from "./lift.ts";

const TEMPLATE_FILES: Record<Service, readonly string[]> = {
  huia: ["compose.yaml"],
  caddy: ["compose.yaml", "Caddyfile"],
  cloudflared: ["compose.yaml"],
};

function writeServiceFilesResult(service: Service): Result.Result<void, FileAccessError> {
  const dir = serviceDir(service);
  const created = createDirectory(dir, 0o700);

  if (Result.isFailure(created)) return created;

  for (const file of TEMPLATE_FILES[service]) {
    const copied = copyTextFile(path.join(TEMPLATE_DIR, service, file), path.join(dir, file));

    if (Result.isFailure(copied)) return copied;
  }

  return Result.void;
}

/** Lists `SERVICES` whose `compose.yaml` exists under `HUIA_ROOT`, in canonical order. */
export function installedServices(): Service[] {
  return SERVICES.filter((service) => existsSync(path.join(serviceDir(service), "compose.yaml")));
}

async function removeServiceResult(
  service: Service,
): Promise<Result.Result<void, CommandError | FileAccessError>> {
  const dir = serviceDir(service);

  if (!existsSync(path.join(dir, "compose.yaml"))) return Result.void;

  const down = await runChecked("docker", [...composeArgs(service), "down", "--remove-orphans"]);

  if (Result.isFailure(down)) return Result.fail(down.failure);

  return removeDirectory(dir);
}

async function ensureProxyNetwork(): Promise<Result.Result<RunResult, CommandError>> {
  const inspect = await run("docker", ["network", "inspect", "proxy"], { capture: true });

  if (Result.isFailure(inspect) || inspect.success.code === 0) return inspect;

  return await runChecked("docker", ["network", "create", "proxy"]);
}

function composeArgs(service: Service): string[] {
  const dir = serviceDir(service);

  return ["compose", "--project-directory", dir, "-f", path.join(dir, "compose.yaml")];
}

async function composeUpResult(service: Service): Promise<Result.Result<RunResult, CommandError>> {
  const network = await ensureProxyNetwork();

  if (Result.isFailure(network)) return network;

  const up = await runChecked("docker", [
    ...composeArgs(service),
    "up",
    "--detach",
    "--remove-orphans",
    "--wait",
    "--wait-timeout",
    "300",
  ]);

  if (Result.isFailure(up) || service !== "caddy") return up;

  return await reloadCaddy();
}

async function reloadCaddy(): Promise<Result.Result<RunResult, CommandError>> {
  return await runChecked("docker", [
    ...composeArgs("caddy"),
    "exec",
    "-T",
    "caddy",
    "caddy",
    "reload",
    "--config",
    "/etc/caddy/Caddyfile",
    "--adapter",
    "caddyfile",
  ]);
}

/** How much of a service's log `composeLogs` shows: the last `tail` lines, then new lines as they arrive when `follow` is set. */
export type LogsOptions = { readonly tail: number; readonly follow: boolean };

async function composeLogsResult(
  service: Service,
  { tail, follow }: LogsOptions,
): Promise<Result.Result<RunResult, CommandError>> {
  return await runChecked("docker", [
    ...composeArgs(service),
    "logs",
    "--tail",
    String(tail),
    ...(follow ? ["--follow"] : []),
  ]);
}

async function runInImageResult(
  release: Release,
  args: readonly string[],
  env: Partial<Record<string, string>>,
): Promise<Result.Result<RunResult, CommandError>> {
  const envArgs = Object.keys(env).flatMap((name) => ["--env", name]);

  return await runChecked(
    "docker",
    [
      "run",
      "--rm",
      "--user",
      "root",
      "--volume",
      `${HUIA_ROOT}:${HUIA_ROOT}`,
      "--env",
      `HUIA_ROOT=${HUIA_ROOT}`,
      "--env",
      `HUIA_IMAGE=${IMAGE}`,
      ...envArgs,
      "--entrypoint",
      "huia",
      imageOf(release),
      ...args,
    ],
    { env },
  );
}

/**
 * Creates `serviceDir(service)` (mode `0o700`) and copies its templates from `TEMPLATE_DIR`.
 *
 * @returns Nothing on success, or `FileAccessError` when the directory cannot be created or a template cannot be copied.
 */
export const writeServiceFiles = liftResult(writeServiceFilesResult);

/**
 * Tears down a service's containers and removes its directory, no-oping if not installed.
 *
 * @returns Nothing on success, `CommandError` when `docker compose down` cannot run or fails, or `FileAccessError` when the directory cannot be removed.
 */
export const removeService = liftAsyncResult(removeServiceResult);

/**
 * Ensures the `proxy` network, starts `service` detached (300s wait), and reloads Caddy for `caddy`.
 *
 * @returns The compose output, or `CommandError` when the network, `docker compose up` or the Caddy reload cannot run or fails.
 */
export const composeUp = liftAsyncResult(composeUpResult);

/**
 * Runs `docker compose logs` for `service`, showing the last `tail` lines and following new ones when `follow` is set.
 *
 * @returns The log run, or `CommandError` when `docker` cannot start or `docker compose logs` exits non-zero.
 */
export const composeLogs = liftAsyncResult(composeLogsResult);

/**
 * Runs the `huia` CLI inside an ephemeral container of `release` with `HUIA_ROOT` mounted.
 *
 * @returns The container run, or `CommandError` when `docker run` cannot start or exits non-zero.
 */
export const runInImage = liftAsyncResult(runInImageResult);

/// <reference types="node" />
import path from "node:path";
import { Effect, FileSystem, Path, Result } from "effect";
import { failFileAccess } from "./errors.ts";
import type { CommandError } from "./errors.ts";
import { HUIA_ROOT, IMAGE, SERVICES, TEMPLATE_DIR, serviceDir } from "./paths.ts";
import type { Service } from "./paths.ts";
import { imageOf } from "./release.ts";
import type { Release } from "./release.ts";
import { run, runChecked } from "./run.ts";
import type { RunResult } from "./run.ts";
import { liftAsyncResult } from "./lift.ts";

const TEMPLATE_FILES: Record<Service, readonly string[]> = {
  huia: ["compose.yaml"],
  caddy: ["compose.yaml", "Caddyfile"],
  cloudflared: ["compose.yaml"],
};

const isInstalled = Effect.fn(function* (service: Service) {
  const fs = yield* FileSystem.FileSystem;
  const paths = yield* Path.Path;
  const composeFile = paths.join(serviceDir(service), "compose.yaml");

  return yield* Effect.orElseSucceed(fs.exists(composeFile), () => false);
});

/** Lists `SERVICES` whose `compose.yaml` exists under `HUIA_ROOT`, in canonical order; one that cannot be checked counts as not installed. */
export function installedServices() {
  return Effect.filter(SERVICES, isInstalled);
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

const composeDown = liftAsyncResult((service: Service) =>
  runChecked("docker", [...composeArgs(service), "down", "--remove-orphans"]),
);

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
 * Uninterruptible, because an interrupted copy would leave a service with some of its files.
 *
 * @returns Nothing on success, or `FileAccessError` when the directory cannot be created or a template cannot be copied.
 */
export const writeServiceFiles = Effect.fn(function* (service: Service) {
  const fs = yield* FileSystem.FileSystem;
  const paths = yield* Path.Path;
  const dir = serviceDir(service);

  yield* fs
    .makeDirectory(dir, { recursive: true, mode: 0o700 })
    .pipe(Effect.catchTag("PlatformError", failFileAccess("createDirectory", dir)));

  for (const file of TEMPLATE_FILES[service]) {
    const template = paths.join(TEMPLATE_DIR, service, file);

    yield* fs
      .copyFile(template, paths.join(dir, file))
      .pipe(Effect.catchTag("PlatformError", failFileAccess("copyFile", template)));
  }
}, Effect.uninterruptible);

/**
 * Tears down a service's containers and removes its directory, no-oping if not installed.
 *
 * @returns Nothing on success, `CommandError` when `docker compose down` cannot run or fails, or `FileAccessError` when the directory cannot be removed.
 */
export const removeService = Effect.fn(function* (service: Service) {
  if (!(yield* isInstalled(service))) return;

  yield* composeDown(service);

  const fs = yield* FileSystem.FileSystem;
  const dir = serviceDir(service);

  yield* fs
    .remove(dir, { recursive: true, force: true })
    .pipe(
      Effect.catchTag("PlatformError", failFileAccess("removeDirectory", dir)),
      Effect.uninterruptible,
    );
});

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

/// <reference types="node" />
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { Result } from "effect";
import type { CommandError, CommandSpawnError } from "./errors.ts";
import { HUIA_ROOT, IMAGE, SERVICES, TEMPLATE_DIR, serviceDir, type Service } from "./paths.ts";
import { imageOf, type Release } from "./release.ts";
import { run, runChecked, type RunResult } from "./run.ts";

const TEMPLATE_FILES: Record<Service, readonly string[]> = {
  huia: ["compose.yaml"],
  caddy: ["compose.yaml", "Caddyfile"],
  cloudflared: ["compose.yaml"],
};

/** Creates `serviceDir(service)` (mode `0o700`) and copies its templates from `TEMPLATE_DIR`. */
export function writeServiceFiles(service: Service): void {
  const dir = serviceDir(service);
  mkdirSync(dir, { recursive: true, mode: 0o700 });

  for (const file of TEMPLATE_FILES[service]) {
    copyFileSync(path.join(TEMPLATE_DIR, service, file), path.join(dir, file));
  }
}

/** Lists `SERVICES` whose `compose.yaml` exists under `HUIA_ROOT`, in canonical order. */
export function installedServices(): Service[] {
  return SERVICES.filter((service) => existsSync(path.join(serviceDir(service), "compose.yaml")));
}

/**
 * Tears down a service's containers and removes its directory, no-oping if not installed.
 *
 * @returns Nothing on success, or `CommandError` when `docker compose down` cannot run or fails.
 */
export async function removeService(service: Service): Promise<Result.Result<void, CommandError>> {
  const dir = serviceDir(service);

  if (!existsSync(path.join(dir, "compose.yaml"))) return Result.void;

  const down = await runChecked("docker", [...composeArgs(service), "down", "--remove-orphans"]);

  if (Result.isFailure(down)) return Result.fail(down.failure);

  rmSync(dir, { recursive: true, force: true });

  return Result.void;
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

/**
 * Ensures the `proxy` network, starts `service` detached (300s wait), and reloads Caddy for `caddy`.
 *
 * @returns The compose output, or `CommandError` when the network, `docker compose up` or the Caddy reload cannot run or fails.
 */
export async function composeUp(service: Service): Promise<Result.Result<RunResult, CommandError>> {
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

/**
 * Runs `docker compose logs` for `service` with any additional `extra` flags.
 *
 * @returns The log run, or `CommandSpawnError` when `docker` cannot start. A non-zero exit from `docker compose logs` is not reported yet.
 */
export async function composeLogs(
  service: Service,
  extra: readonly string[],
): Promise<Result.Result<RunResult, CommandSpawnError>> {
  return await run("docker", [...composeArgs(service), "logs", ...extra]);
}

/**
 * Runs the `huia` CLI inside an ephemeral container of `release` with `HUIA_ROOT` mounted.
 *
 * @returns The container run, or `CommandError` when `docker run` cannot start or exits non-zero.
 */
export async function runInImage(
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

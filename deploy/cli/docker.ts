/// <reference types="node" />
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { HUIA_ROOT, IMAGE, SERVICES, TEMPLATE_DIR, serviceDir, type Service } from "./paths.ts";
import { imageOf, type Release } from "./release.ts";
import { run, runOrThrow } from "./run.ts";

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

/** Tears down a service's containers and removes its directory, no-oping if not installed. */
export async function removeService(service: Service): Promise<void> {
  const dir = serviceDir(service);

  if (!existsSync(path.join(dir, "compose.yaml"))) return;

  await runOrThrow("docker", [...composeArgs(service), "down", "--remove-orphans"]);
  rmSync(dir, { recursive: true, force: true });
}

async function ensureProxyNetwork(): Promise<void> {
  const inspect = await run("docker", ["network", "inspect", "proxy"], { capture: true });

  if (inspect.code !== 0) await runOrThrow("docker", ["network", "create", "proxy"]);
}

function composeArgs(service: Service): string[] {
  const dir = serviceDir(service);

  return ["compose", "--project-directory", dir, "-f", path.join(dir, "compose.yaml")];
}

/** Ensures the `proxy` network, starts `service` detached (300s wait), and reloads Caddy for `caddy`. */
export async function composeUp(service: Service): Promise<void> {
  await ensureProxyNetwork();
  await runOrThrow("docker", [
    ...composeArgs(service),
    "up",
    "--detach",
    "--remove-orphans",
    "--wait",
    "--wait-timeout",
    "300",
  ]);

  if (service === "caddy") await reloadCaddy();
}

async function reloadCaddy(): Promise<void> {
  await runOrThrow("docker", [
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

/** Runs `docker compose logs` for `service` with any additional `extra` flags. */
export async function composeLogs(service: Service, extra: readonly string[]): Promise<void> {
  await run("docker", [...composeArgs(service), "logs", ...extra]);
}

/** Runs the `huia` CLI inside an ephemeral container of `release` with `HUIA_ROOT` mounted. */
export async function runInImage(
  release: Release,
  args: readonly string[],
  env: Partial<Record<string, string>>,
): Promise<void> {
  const envArgs = Object.keys(env).flatMap((name) => ["--env", name]);

  await runOrThrow(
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

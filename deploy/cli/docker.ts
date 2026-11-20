/// <reference types="node" />
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { HUIA_ROOT, IMAGE, SERVICES, TEMPLATE_DIR, serviceDir, type Service } from "./paths.ts";
import { run, runOrThrow } from "./run.ts";

const TEMPLATE_FILES: Record<Service, readonly string[]> = {
  huia: ["compose.yaml"],
  caddy: ["compose.yaml", "Caddyfile"],
  cloudflared: ["compose.yaml"],
};

export function writeServiceFiles(service: Service): void {
  const dir = serviceDir(service);
  mkdirSync(dir, { recursive: true, mode: 0o700 });

  for (const file of TEMPLATE_FILES[service]) {
    copyFileSync(path.join(TEMPLATE_DIR, service, file), path.join(dir, file));
  }
}

export function installedServices(): Service[] {
  return SERVICES.filter((service) => existsSync(path.join(serviceDir(service), "compose.yaml")));
}

async function ensureProxyNetwork(): Promise<void> {
  const inspect = await run("docker", ["network", "inspect", "proxy"], { capture: true });

  if (inspect.code !== 0) await runOrThrow("docker", ["network", "create", "proxy"]);
}

function composeArgs(service: Service): string[] {
  const dir = serviceDir(service);

  return ["compose", "--project-directory", dir, "-f", path.join(dir, "compose.yaml")];
}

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
}

export async function composeLogs(service: Service, extra: readonly string[]): Promise<void> {
  await run("docker", [...composeArgs(service), "logs", ...extra]);
}

export function imageRef(tag: string): string {
  return `${IMAGE}:${tag}`;
}

export async function pullImage(tag: string): Promise<void> {
  await runOrThrow("docker", ["pull", imageRef(tag)]);
}

export async function runInImage(
  tag: string,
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
      ...envArgs,
      "--entrypoint",
      "huia",
      imageRef(tag),
      ...args,
    ],
    { env },
  );
}

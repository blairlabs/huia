import { BunServices } from "@effect/platform-bun";
import { Context, Effect, FileSystem, Layer, Path } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { z } from "zod";
import { failFileAccess } from "./errors.ts";
import type { CommandError, CommandOutputError } from "./errors.ts";
import { HUIA_ROOT, IMAGE, SERVICES, TEMPLATE_DIR, serviceDir } from "./paths.ts";
import type { Service } from "./paths.ts";
import { parseCommandOutput, run, runChecked } from "./run.ts";
import type { RunOptions } from "./run.ts";

/** How much of a service's log `composeLogs` shows: the last `tail` lines, then new lines as they arrive when `follow` is set. */
export type LogsOptions = { readonly tail: number; readonly follow: boolean };

/** The Docker CLI on this machine, for the managed Compose services and Huia's images. */
export interface IDocker {
  /**
   * Ensures the `proxy` network, starts `service` detached (300s wait), and reloads Caddy for `caddy`.
   *
   * @returns Nothing on success, or `CommandError` when the network, `docker compose up` or the Caddy reload cannot run or fails.
   */
  readonly composeUp: (service: Service) => Effect.Effect<void, CommandError>;

  /**
   * Stops and removes the containers of `service`.
   *
   * @returns Nothing on success, or `CommandError` when `docker compose down` cannot run or fails.
   */
  readonly composeDown: (service: Service) => Effect.Effect<void, CommandError>;

  /**
   * Shows the log of `service` on the terminal, following new lines when `follow` is set.
   *
   * @returns Nothing once the log ends, or `CommandError` when `docker compose logs` cannot run or fails.
   */
  readonly composeLogs: (
    service: Service,
    options: LogsOptions,
  ) => Effect.Effect<void, CommandError>;

  /**
   * Pulls `image` and reads the `repository@digest` references Docker holds for it.
   *
   * @returns The references, `CommandError` when `docker pull` or `docker image inspect` cannot run or fails, or `CommandOutputError` when the inspected digests are not a string array.
   */
  readonly pullImage: (
    image: string,
  ) => Effect.Effect<readonly string[], CommandError | CommandOutputError>;

  /**
   * Runs the `huia` CLI inside an ephemeral container of `image` with `HUIA_ROOT` mounted.
   *
   * @returns Nothing on success, or `CommandError` when `docker run` cannot start or exits non-zero.
   */
  readonly runInImage: (
    image: string,
    args: readonly string[],
    env: Partial<Record<string, string>>,
  ) => Effect.Effect<void, CommandError>;
}

/** Effect service wrapping the Docker CLI for the deploy CLI. */
export class Docker extends Context.Service<Docker, IDocker>()("huia/Docker") {}

/** Builds the `Docker` service that runs `docker` as a child process. */
export const makeDocker = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const paths = yield* Path.Path;

  const docker = (args: readonly string[], options?: RunOptions) =>
    runChecked("docker", args, options).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    );

  const compose = (service: Service, args: readonly string[]) => {
    const dir = serviceDir(service);

    return docker([
      "compose",
      "--project-directory",
      dir,
      "-f",
      paths.join(dir, "compose.yaml"),
      ...args,
    ]);
  };

  const ensureProxyNetwork = Effect.gen(function* () {
    const inspect = yield* run("docker", ["network", "inspect", "proxy"], { capture: true }).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    );

    if (inspect.code !== 0) yield* docker(["network", "create", "proxy"]);
  });

  const reloadCaddy = compose("caddy", [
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

  return Docker.of({
    composeUp: Effect.fn("Docker.composeUp")(function* (service) {
      yield* ensureProxyNetwork;
      yield* compose(service, [
        "up",
        "--detach",
        "--remove-orphans",
        "--wait",
        "--wait-timeout",
        "300",
      ]);

      if (service === "caddy") yield* reloadCaddy;
    }),
    composeDown: Effect.fn("Docker.composeDown")(function* (service) {
      yield* compose(service, ["down", "--remove-orphans"]);
    }),
    composeLogs: Effect.fn("Docker.composeLogs")(function* (service, { tail, follow }) {
      yield* compose(service, ["logs", "--tail", String(tail), ...(follow ? ["--follow"] : [])]);
    }),
    pullImage: Effect.fn("Docker.pullImage")(function* (image) {
      yield* docker(["pull", image]);

      const { stdout } = yield* docker(
        ["image", "inspect", "--format", "{{json .RepoDigests}}", image],
        { capture: true },
      );

      return yield* Effect.fromResult(
        parseCommandOutput(
          "pullImage",
          "docker image inspect",
          stdout,
          z.array(z.string()),
          "Check that Docker is working, then run the command again.",
        ),
      );
    }),
    runInImage: Effect.fn("Docker.runInImage")(function* (image, args, env) {
      yield* docker(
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
          ...Object.keys(env).flatMap((name) => ["--env", name]),
          "--entrypoint",
          "huia",
          image,
          ...args,
        ],
        { env },
      );
    }),
  });
});

/** `Docker` Layer built by `makeDocker`; it needs a `ChildProcessSpawner` and `Path`. */
export const dockerLayerWithoutDependencies = Layer.effect(Docker, makeDocker);

/** Production `Docker` Layer that spawns processes with Bun. */
export const dockerLayer = dockerLayerWithoutDependencies.pipe(Layer.provide(BunServices.layer));

/** `Docker` Layer where every command succeeds without running, logs are empty, and each pulled image has one digest. */
export const dockerTestLayer = Layer.succeed(Docker, {
  composeUp: () => Effect.void,
  composeDown: () => Effect.void,
  composeLogs: () => Effect.void,
  pullImage: (image) =>
    Effect.succeed([`${image.slice(0, image.lastIndexOf(":"))}@sha256:${"0".repeat(64)}`]),
  runInImage: () => Effect.void,
});

const TEMPLATE_FILES: Record<Service, readonly string[]> = {
  huia: ["compose.yaml"],
  caddy: ["compose.yaml", "Caddyfile"],
  cloudflared: ["compose.yaml"],
};

/**
 * Checks whether the `compose.yaml` of `service` exists under `HUIA_ROOT`.
 *
 * @returns Whether `service` is installed, or `FileAccessError` when its `compose.yaml` cannot be checked.
 */
export const isInstalled = Effect.fn(function* (service: Service) {
  const fs = yield* FileSystem.FileSystem;
  const paths = yield* Path.Path;
  const composeFile = paths.join(serviceDir(service), "compose.yaml");

  return yield* fs
    .exists(composeFile)
    .pipe(Effect.catchTag("PlatformError", failFileAccess("readFile", composeFile)));
});

/**
 * Lists `SERVICES` whose `compose.yaml` exists under `HUIA_ROOT`, in canonical order.
 *
 * @returns The installed services, or `FileAccessError` when a `compose.yaml` cannot be checked.
 */
export function installedServices() {
  return Effect.filter(SERVICES, isInstalled);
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
 * @returns Nothing on success, `CommandError` when `docker compose down` cannot run or fails, or `FileAccessError` when its `compose.yaml` cannot be checked or the directory cannot be removed.
 */
export const removeService = Effect.fn(function* (service: Service) {
  if (!(yield* isInstalled(service))) return;

  yield* (yield* Docker).composeDown(service);

  const fs = yield* FileSystem.FileSystem;
  const dir = serviceDir(service);

  yield* fs
    .remove(dir, { recursive: true, force: true })
    .pipe(
      Effect.catchTag("PlatformError", failFileAccess("removeDirectory", dir)),
      Effect.uninterruptible,
    );
});

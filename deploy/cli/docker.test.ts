import path from "node:path";
import { Effect, FileSystem, Layer } from "effect";
import type { Path } from "effect";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { recordCommands } from "./commands-test-helper.ts";
import type { SpawnedCommand } from "./commands-test-helper.ts";
import type { Docker as DockerService } from "./docker.ts";
import { CommandFailedError } from "./errors.ts";
import {
  emptyDirectory,
  fileExists,
  fileMode,
  readFile,
  runFiles,
  tempDirectory,
  writeFile,
} from "./files-test-helper.ts";
import type { RunResult } from "./run.ts";

const root = await tempDirectory("huia-docker-");

vi.stubEnv("HUIA_ROOT", root);

const {
  Docker,
  dockerLayerWithoutDependencies,
  installedServices,
  removeService,
  writeServiceFiles,
} = await import("./docker.ts");

beforeEach(async () => {
  await emptyDirectory(root);
});

function dockerAnswering(answer?: (command: SpawnedCommand) => Partial<RunResult>) {
  const { spawned, layer } = recordCommands(answer);
  const dockerLayer = dockerLayerWithoutDependencies.pipe(Layer.provide(layer));

  return {
    commands: () => spawned.map(({ args }) => args.join(" ")),
    use: <A, E>(program: Effect.Effect<A, E, DockerService | FileSystem.FileSystem | Path.Path>) =>
      runFiles(Effect.provide(program, dockerLayer)),
  };
}

const failing = () => ({ code: 3, stderr: "no such service" });

const compose = (service: string) =>
  `compose --project-directory ${root}/${service} -f ${root}/${service}/compose.yaml`;

test("following logs asks docker compose to follow after the tail", async () => {
  const { commands, use } = dockerAnswering();

  await use(Docker.use((docker) => docker.composeLogs("huia", { tail: 5, follow: false })));
  await use(Docker.use((docker) => docker.composeLogs("huia", { tail: 100, follow: true })));

  expect(commands()).toEqual([
    `${compose("huia")} logs --tail 5`,
    `${compose("huia")} logs --tail 100 --follow`,
  ]);
});

test("a docker compose logs that exits non-zero is no longer ignored", async () => {
  const { use } = dockerAnswering(failing);

  const failure = await use(
    Effect.flip(Docker.use((docker) => docker.composeLogs("huia", { tail: 100, follow: true }))),
  );

  expect(failure).toBeInstanceOf(CommandFailedError);
  expect(failure).toMatchObject({ exitCode: 3, subcommand: "compose" });
});

test("starting Caddy creates a missing proxy network first and reloads Caddy last", async () => {
  const { commands, use } = dockerAnswering(({ args }) =>
    args.includes("inspect") ? { code: 1 } : {},
  );

  await use(Docker.use((docker) => docker.composeUp("caddy")));

  expect(commands()).toEqual([
    "network inspect proxy",
    "network create proxy",
    `${compose("caddy")} up --detach --remove-orphans --wait --wait-timeout 300`,
    `${compose("caddy")} exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile`,
  ]);
});

test("starting another service keeps an existing network and reloads nothing", async () => {
  const { commands, use } = dockerAnswering();

  await use(Docker.use((docker) => docker.composeUp("huia")));

  expect(commands()).toEqual([
    "network inspect proxy",
    `${compose("huia")} up --detach --remove-orphans --wait --wait-timeout 300`,
  ]);
});

test("a command run in an image gets its variables by name, so values stay out of the arguments", async () => {
  const { layer, spawned } = recordCommands();

  await Effect.runPromise(
    Docker.use((docker) =>
      docker.runInImage("huia:v1", ["deploy-backend"], { CONVEX_DEPLOY_KEY: "prod:key" }),
    ).pipe(Effect.provide(dockerLayerWithoutDependencies), Effect.provide(layer)),
  );

  expect(spawned[0]?.args.join(" ")).toContain(
    "--env CONVEX_DEPLOY_KEY --entrypoint huia huia:v1 deploy-backend",
  );
  expect(spawned[0]?.args.join(" ")).not.toContain("prod:key");
  expect(spawned[0]?.options.env).toEqual({ CONVEX_DEPLOY_KEY: "prod:key" });
});

test("a service counts as installed once its files are written, in a private directory", async () => {
  expect(await runFiles(installedServices())).toEqual([]);

  await runFiles(writeServiceFiles("caddy"));
  await runFiles(writeServiceFiles("huia"));

  expect(await runFiles(installedServices())).toEqual(["huia", "caddy"]);
  expect(await readFile(path.join(root, "caddy", "Caddyfile"))).toBe(
    await readFile("deploy/caddy/Caddyfile"),
  );
  expect(await fileMode(path.join(root, "caddy"))).toBe(0o700);
});

test("a template that does not exist is named in the failure", async () => {
  const failure = await runFiles(
    Effect.flip(writeServiceFiles("huia")).pipe(
      Effect.provide(FileSystem.layerNoop({ makeDirectory: () => Effect.void })),
    ),
  );

  expect(failure).toMatchObject({
    operation: "copyFile",
    reason: "NotFound",
    file: path.resolve("deploy/huia/compose.yaml"),
  });
});

test("a service that cannot be checked is named in the failure instead of counting as not installed", async () => {
  const { commands, use } = dockerAnswering();
  await writeFile(path.join(root, "caddy"), "not a directory");

  const unchecked = { operation: "readFile", file: path.join(root, "caddy", "compose.yaml") };

  expect(await use(Effect.flip(installedServices()))).toMatchObject(unchecked);
  expect(await use(Effect.flip(removeService("caddy")))).toMatchObject(unchecked);
  expect(commands()).toEqual([]);
});

test("removing a service stops its containers and deletes its directory", async () => {
  const { commands, use } = dockerAnswering();

  await use(writeServiceFiles("caddy"));
  await use(removeService("caddy"));

  expect(commands()).toEqual([`${compose("caddy")} down --remove-orphans`]);
  expect(await fileExists(path.join(root, "caddy"))).toBe(false);
});

test("removing a service that is not installed does nothing", async () => {
  const { commands, use } = dockerAnswering(failing);

  await use(removeService("caddy"));

  expect(commands()).toEqual([]);
});

test("a service whose containers cannot be stopped keeps its directory", async () => {
  const { use } = dockerAnswering(failing);

  await use(writeServiceFiles("caddy"));

  expect(await use(Effect.flip(removeService("caddy")))).toBeInstanceOf(CommandFailedError);
  expect(await fileExists(path.join(root, "caddy", "compose.yaml"))).toBe(true);
});

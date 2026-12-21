import path from "node:path";
import { Effect, FileSystem, Result } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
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

const root = await tempDirectory("huia-docker-");

vi.stubEnv("HUIA_ROOT", root);

const { composeLogs, installedServices, removeService, writeServiceFiles } =
  await import("./docker.ts");

beforeEach(async () => {
  await emptyDirectory(root);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function dockerExiting(code: number): Promise<() => Promise<string>> {
  const directory = await tempDirectory("huia-docker-bin-");
  const script = path.join(directory, "docker");
  const args = path.join(directory, "args");
  await writeFile(
    script,
    `#!/bin/sh\necho "$@" >"${args}"\necho "no such service" >&2\nexit ${code}\n`,
    0o755,
  );
  vi.stubEnv("PATH", `${directory}:${process.env.PATH ?? ""}`);

  return async () => (await readFile(args)).trim();
}

test("logs from a service that exits cleanly come back as a value", async () => {
  const args = await dockerExiting(0);

  const result = await Effect.runPromise(
    Effect.result(composeLogs("huia", { tail: 5, follow: false })),
  );

  expect(Result.isSuccess(result)).toBe(true);
  expect(await args()).toMatch(/ logs --tail 5$/);
});

test("following logs asks docker compose to follow after the tail", async () => {
  const args = await dockerExiting(0);

  await Effect.runPromise(Effect.result(composeLogs("huia", { tail: 100, follow: true })));

  expect(await args()).toMatch(/ logs --tail 100 --follow$/);
});

test("a docker compose logs that exits non-zero is no longer ignored", async () => {
  await dockerExiting(3);

  const result = await Effect.runPromise(
    Effect.result(composeLogs("huia", { tail: 100, follow: true })),
  );

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(CommandFailedError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    exitCode: 3,
    subcommand: "compose",
  });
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

test("a service that cannot be checked counts as not installed", async () => {
  await writeFile(path.join(root, "huia"), "not a directory");

  expect(await runFiles(installedServices())).toEqual([]);
});

test("removing a service stops its containers and deletes its directory", async () => {
  const args = await dockerExiting(0);

  await runFiles(writeServiceFiles("caddy"));
  await runFiles(removeService("caddy"));

  expect(await args()).toMatch(/ down --remove-orphans$/);
  expect(await fileExists(path.join(root, "caddy"))).toBe(false);
});

test("removing a service that is not installed does nothing", async () => {
  await dockerExiting(3);

  const result = await runFiles(Effect.result(removeService("caddy")));

  expect(Result.isSuccess(result)).toBe(true);
});

test("a service whose containers cannot be stopped keeps its directory", async () => {
  await dockerExiting(3);

  await runFiles(writeServiceFiles("caddy"));

  expect(await runFiles(Effect.flip(removeService("caddy")))).toBeInstanceOf(CommandFailedError);
  expect(await fileExists(path.join(root, "caddy", "compose.yaml"))).toBe(true);
});

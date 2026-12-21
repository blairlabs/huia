import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BunFileSystem } from "@effect/platform-bun";
import { Effect, FileSystem, Result } from "effect";
import type { Layer } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { CommandFailedError } from "./errors.ts";

const root = mkdtempSync(path.join(tmpdir(), "huia-docker-"));

vi.stubEnv("HUIA_ROOT", root);

const { composeLogs, installedServices, removeService, writeServiceFiles } =
  await import("./docker.ts");

beforeEach(() => {
  for (const service of ["huia", "caddy"]) {
    rmSync(path.join(root, service), { force: true, recursive: true });
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function dockerExiting(code: number): () => string {
  const directory = mkdtempSync(path.join(tmpdir(), "huia-docker-bin-"));
  const script = path.join(directory, "docker");
  const args = path.join(directory, "args");
  writeFileSync(
    script,
    `#!/bin/sh\necho "$@" >"${args}"\necho "no such service" >&2\nexit ${code}\n`,
  );
  chmodSync(script, 0o755);
  vi.stubEnv("PATH", `${directory}:${process.env.PATH ?? ""}`);

  return () => readFileSync(args, "utf8").trim();
}

test("logs from a service that exits cleanly come back as a value", async () => {
  const args = dockerExiting(0);

  const result = await Effect.runPromise(
    Effect.result(composeLogs("huia", { tail: 5, follow: false })),
  );

  expect(Result.isSuccess(result)).toBe(true);
  expect(args()).toMatch(/ logs --tail 5$/);
});

test("following logs asks docker compose to follow after the tail", async () => {
  const args = dockerExiting(0);

  await Effect.runPromise(Effect.result(composeLogs("huia", { tail: 100, follow: true })));

  expect(args()).toMatch(/ logs --tail 100 --follow$/);
});

test("a docker compose logs that exits non-zero is no longer ignored", async () => {
  dockerExiting(3);

  const result = await Effect.runPromise(
    Effect.result(composeLogs("huia", { tail: 100, follow: true })),
  );

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(CommandFailedError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    exitCode: 3,
    subcommand: "compose",
  });
});

function runFiles<A, E>(
  program: Effect.Effect<A, E, FileSystem.FileSystem>,
  layer: Layer.Layer<FileSystem.FileSystem> = BunFileSystem.layer,
) {
  return Effect.runPromise(Effect.provide(program, layer));
}

test("a service counts as installed once its files are written, in a private directory", async () => {
  expect(await runFiles(installedServices())).toEqual([]);

  await runFiles(writeServiceFiles("caddy"));
  await runFiles(writeServiceFiles("huia"));

  expect(await runFiles(installedServices())).toEqual(["huia", "caddy"]);
  expect(readFileSync(path.join(root, "caddy", "Caddyfile"), "utf8")).toBe(
    readFileSync("deploy/caddy/Caddyfile", "utf8"),
  );
  expect(statSync(path.join(root, "caddy")).mode & 0o777).toBe(0o700);
});

test("a template that does not exist is named in the failure", async () => {
  const failure = await runFiles(
    Effect.flip(writeServiceFiles("huia")),
    FileSystem.layerNoop({ makeDirectory: () => Effect.void }),
  );

  expect(failure).toMatchObject({
    operation: "copyFile",
    reason: "NotFound",
    file: path.resolve("deploy/huia/compose.yaml"),
  });
});

test("a service that cannot be checked counts as not installed", async () => {
  writeFileSync(path.join(root, "huia"), "not a directory");

  expect(await runFiles(installedServices())).toEqual([]);
});

test("removing a service stops its containers and deletes its directory", async () => {
  const args = dockerExiting(0);

  await runFiles(writeServiceFiles("caddy"));
  await runFiles(removeService("caddy"));

  expect(args()).toMatch(/ down --remove-orphans$/);
  expect(existsSync(path.join(root, "caddy"))).toBe(false);
});

test("removing a service that is not installed does nothing", async () => {
  dockerExiting(3);

  const result = await runFiles(Effect.result(removeService("caddy")));

  expect(Result.isSuccess(result)).toBe(true);
});

test("a service whose containers cannot be stopped keeps its directory", async () => {
  dockerExiting(3);

  await runFiles(writeServiceFiles("caddy"));

  expect(await runFiles(Effect.flip(removeService("caddy")))).toBeInstanceOf(CommandFailedError);
  expect(existsSync(path.join(root, "caddy", "compose.yaml"))).toBe(true);
});

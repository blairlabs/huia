import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Effect, Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { composeLogs } from "./docker.ts";
import { CommandFailedError } from "./errors.ts";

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

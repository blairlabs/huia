import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { composeLogs } from "./docker.ts";
import { CommandFailedError } from "./errors.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

function dockerExiting(code: number): void {
  const directory = mkdtempSync(path.join(tmpdir(), "huia-docker-bin-"));
  const script = path.join(directory, "docker");
  writeFileSync(script, `#!/bin/sh\necho "no such service" >&2\nexit ${code}\n`);
  chmodSync(script, 0o755);
  vi.stubEnv("PATH", `${directory}:${process.env.PATH ?? ""}`);
}

test("logs from a service that exits cleanly come back as a value", async () => {
  dockerExiting(0);

  expect(Result.isSuccess(await composeLogs("huia", ["--tail", "5"]))).toBe(true);
});

test("a docker compose logs that exits non-zero is no longer ignored", async () => {
  dockerExiting(3);

  const result = await composeLogs("huia", []);

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(CommandFailedError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    exitCode: 3,
    subcommand: "compose",
  });
});

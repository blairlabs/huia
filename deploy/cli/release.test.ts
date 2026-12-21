import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BunFileSystem } from "@effect/platform-bun";
import { Effect, Result } from "effect";
import type { FileSystem } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { CommandOutputError, ReleaseError } from "./errors.ts";

const root = mkdtempSync(path.join(tmpdir(), "huia-release-"));

vi.stubEnv("HUIA_ROOT", root);

const { parseRelease, pullRelease, readRelease, writeRelease } = await import("./release.ts");

test("a release pinned by digest keeps its tag for display", () => {
  expect(parseRelease("v1.2.3@sha256:abc\n")).toEqual({
    tag: "v1.2.3",
    ref: "v1.2.3@sha256:abc",
  });
  expect(parseRelease("v1.2.3")).toEqual({ tag: "v1.2.3", ref: "v1.2.3" });
});

function runFiles<A, E>(program: Effect.Effect<A, E, FileSystem.FileSystem>) {
  return Effect.runPromise(Effect.provide(program, BunFileSystem.layer));
}

test("a server with no recorded release is told to run the installer", async () => {
  expect(await runFiles(Effect.flip(readRelease()))).toMatchObject({
    operation: "readRelease",
    reason: "NotRecorded",
  });
});

test("a recorded release reads back from a private file", async () => {
  const file = path.join(root, "release");

  await runFiles(writeRelease({ tag: "v1.2.3", ref: "v1.2.3@sha256:abc" }));

  expect(await runFiles(readRelease())).toEqual({ tag: "v1.2.3", ref: "v1.2.3@sha256:abc" });
  expect(readFileSync(file, "utf8")).toBe("v1.2.3@sha256:abc\n");
  expect(statSync(file).mode & 0o777).toBe(0o600);
});

test("recording a release in a missing directory reports the file and that it does not exist", async () => {
  rmSync(root, { recursive: true });

  expect(await runFiles(Effect.flip(writeRelease({ tag: "v1.2.3", ref: "v1.2.3" })))).toMatchObject(
    {
      operation: "writeFile",
      reason: "NotFound",
      file: path.join(root, "release"),
    },
  );
});

function fakeDocker(inspectOutput: string): void {
  const directory = mkdtempSync(path.join(tmpdir(), "huia-docker-bin-"));
  const script = path.join(directory, "docker");
  writeFileSync(
    script,
    `#!/bin/sh
case "$1 $2" in
  "pull "*) exit 0 ;;
  "image inspect") printf '%s' "$FAKE_INSPECT_OUTPUT" ;;
  *) echo broken >&2; exit 3 ;;
esac
`,
  );
  chmodSync(script, 0o755);
  vi.stubEnv("PATH", `${directory}:${process.env.PATH ?? ""}`);
  vi.stubEnv("FAKE_INSPECT_OUTPUT", inspectOutput);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

test("a pulled image is pinned by the digest Docker reports", async () => {
  fakeDocker('["ghcr.io/blairlabs/huia@sha256:abc"]');

  const result = await Effect.runPromise(Effect.result(pullRelease("v1.2.3")));

  expect(Result.getOrThrow(result)).toEqual({ tag: "v1.2.3", ref: "v1.2.3@sha256:abc" });
});

test("an image with no digest reports which image and how to proceed", async () => {
  fakeDocker("[]");

  const result = await Effect.runPromise(Effect.result(pullRelease("v1.2.3")));

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(ReleaseError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "DigestMissing" });
  expect(Result.isFailure(result) && result.failure.message).toContain(
    "docker image rm ghcr.io/blairlabs/huia:v1.2.3",
  );
  expect(Result.isFailure(result) && result.failure.message).not.toContain("published");
});

test("inspect output that is not JSON is reported as unusable command output", async () => {
  fakeDocker("<html>");

  const result = await Effect.runPromise(Effect.result(pullRelease("v1.2.3")));

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(CommandOutputError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "InvalidJson",
    command: "docker image inspect",
  });
});

test("inspect output of the wrong shape is reported as unusable command output", async () => {
  fakeDocker('{"RepoDigests": []}');

  const result = await Effect.runPromise(Effect.result(pullRelease("v1.2.3")));

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnexpectedShape",
  });
  expect(Result.isFailure(result) && result.failure.message).toContain(
    "Check that Docker is working",
  );
  expect(Result.isFailure(result) && result.failure.message).not.toContain("backend");
});

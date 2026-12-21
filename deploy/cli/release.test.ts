import path from "node:path";
import { Effect, FileSystem, Result } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { CommandOutputError, ReleaseError } from "./errors.ts";
import {
  emptyDirectory,
  fileMode,
  readFile,
  runFiles,
  tempDirectory,
  writeFile,
} from "./files-test-helper.ts";

const root = await tempDirectory("huia-release-");

vi.stubEnv("HUIA_ROOT", root);

const { parseRelease, pullRelease, readRelease, writeRelease } = await import("./release.ts");

beforeEach(async () => {
  await emptyDirectory(root);
});

test("a release pinned by digest keeps its tag for display", () => {
  expect(parseRelease("v1.2.3@sha256:abc\n")).toEqual({
    tag: "v1.2.3",
    ref: "v1.2.3@sha256:abc",
  });
  expect(parseRelease("v1.2.3")).toEqual({ tag: "v1.2.3", ref: "v1.2.3" });
});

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
  expect(await readFile(file)).toBe("v1.2.3@sha256:abc\n");
  expect(await fileMode(file)).toBe(0o600);
});

test("recording a release in a missing directory reports the file and that it does not exist", async () => {
  await runFiles(FileSystem.FileSystem.use((fs) => fs.remove(root, { recursive: true })));

  expect(await runFiles(Effect.flip(writeRelease({ tag: "v1.2.3", ref: "v1.2.3" })))).toMatchObject(
    {
      operation: "writeFile",
      reason: "NotFound",
      file: path.join(root, "release"),
    },
  );
});

async function fakeDocker(inspectOutput: string): Promise<void> {
  const directory = await tempDirectory("huia-docker-bin-");
  const script = path.join(directory, "docker");
  await writeFile(
    script,
    `#!/bin/sh
case "$1 $2" in
  "pull "*) exit 0 ;;
  "image inspect") printf '%s' "$FAKE_INSPECT_OUTPUT" ;;
  *) echo broken >&2; exit 3 ;;
esac
`,
    0o755,
  );
  vi.stubEnv("PATH", `${directory}:${process.env.PATH ?? ""}`);
  vi.stubEnv("FAKE_INSPECT_OUTPUT", inspectOutput);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

test("a pulled image is pinned by the digest Docker reports", async () => {
  await fakeDocker('["ghcr.io/blairlabs/huia@sha256:abc"]');

  const result = await Effect.runPromise(Effect.result(pullRelease("v1.2.3")));

  expect(Result.getOrThrow(result)).toEqual({ tag: "v1.2.3", ref: "v1.2.3@sha256:abc" });
});

test("an image with no digest reports which image and how to proceed", async () => {
  await fakeDocker("[]");

  const result = await Effect.runPromise(Effect.result(pullRelease("v1.2.3")));

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(ReleaseError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "DigestMissing" });
  expect(Result.isFailure(result) && result.failure.message).toContain(
    "docker image rm ghcr.io/blairlabs/huia:v1.2.3",
  );
  expect(Result.isFailure(result) && result.failure.message).not.toContain("published");
});

test("inspect output that is not JSON is reported as unusable command output", async () => {
  await fakeDocker("<html>");

  const result = await Effect.runPromise(Effect.result(pullRelease("v1.2.3")));

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(CommandOutputError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "InvalidJson",
    command: "docker image inspect",
  });
});

test("inspect output of the wrong shape is reported as unusable command output", async () => {
  await fakeDocker('{"RepoDigests": []}');

  const result = await Effect.runPromise(Effect.result(pullRelease("v1.2.3")));

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnexpectedShape",
  });
  expect(Result.isFailure(result) && result.failure.message).toContain(
    "Check that Docker is working",
  );
  expect(Result.isFailure(result) && result.failure.message).not.toContain("backend");
});

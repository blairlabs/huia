import path from "node:path";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Layer } from "effect";
import { beforeEach, test, vi } from "vite-plus/test";
import { recordCommands } from "./commands-test-helper.ts";
import { CommandOutputError, ReleaseError } from "./errors.ts";
import { emptyDirectory, filesLayer, tempDirectory } from "./files-test-helper.ts";

const root = await tempDirectory("huia-release-");

vi.stubEnv("HUIA_ROOT", root);

const { parseRelease, pullRelease, readRelease, writeRelease } = await import("./release.ts");

const { dockerLayerWithoutDependencies } = await import("./docker.ts");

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

it.effect("a server with no recorded release is told to run the installer", () =>
  Effect.gen(function* () {
    expect(yield* Effect.flip(readRelease())).toMatchObject({
      operation: "readRelease",
      reason: "NotRecorded",
    });
  }).pipe(Effect.provide(filesLayer)),
);

it.effect("a recorded release reads back from a private file", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = path.join(root, "release");

    yield* writeRelease({ tag: "v1.2.3", ref: "v1.2.3@sha256:abc" });

    expect(yield* readRelease()).toEqual({ tag: "v1.2.3", ref: "v1.2.3@sha256:abc" });
    expect(yield* fs.readFileString(file)).toBe("v1.2.3@sha256:abc\n");
    expect((yield* fs.stat(file)).mode & 0o777).toBe(0o600);
  }).pipe(Effect.provide(filesLayer)),
);

it.effect(
  "recording a release in a missing directory reports the file and that it does not exist",
  () =>
    Effect.gen(function* () {
      yield* FileSystem.FileSystem.use((fs) => fs.remove(root, { recursive: true }));

      expect(yield* Effect.flip(writeRelease({ tag: "v1.2.3", ref: "v1.2.3" }))).toMatchObject({
        operation: "writeFile",
        reason: "NotFound",
        file: path.join(root, "release"),
      });
    }).pipe(Effect.provide(filesLayer)),
);

function pulling(inspectOutput: string) {
  const { layer, spawned } = recordCommands(({ args }) =>
    args[0] === "image" ? { stdout: inspectOutput } : {},
  );

  const dockerLayer = dockerLayerWithoutDependencies.pipe(Layer.provide(layer));

  return { spawned, pull: pullRelease("v1.2.3").pipe(Effect.provide(dockerLayer)) };
}

it.effect("a pulled image is pinned by the digest Docker reports", () =>
  Effect.gen(function* () {
    const { pull, spawned } = pulling('["ghcr.io/blairlabs/huia@sha256:abc"]');

    expect(yield* pull).toEqual({ tag: "v1.2.3", ref: "v1.2.3@sha256:abc" });
    expect(spawned.map(({ args }) => args.join(" "))).toEqual([
      "pull ghcr.io/blairlabs/huia:v1.2.3",
      "image inspect --format {{json .RepoDigests}} ghcr.io/blairlabs/huia:v1.2.3",
    ]);
  }),
);

it.effect("an image with no digest reports which image and how to proceed", () =>
  Effect.gen(function* () {
    const failure = yield* Effect.flip(pulling("[]").pull);

    expect(failure).toBeInstanceOf(ReleaseError);
    expect(failure).toMatchObject({ reason: "DigestMissing" });
    expect(failure.message).toContain("docker image rm ghcr.io/blairlabs/huia:v1.2.3");
    expect(failure.message).not.toContain("published");
  }),
);

it.effect("inspect output that is not JSON is reported as unusable command output", () =>
  Effect.gen(function* () {
    const failure = yield* Effect.flip(pulling("<html>").pull);

    expect(failure).toBeInstanceOf(CommandOutputError);
    expect(failure).toMatchObject({
      reason: "InvalidJson",
      command: "docker image inspect",
    });
  }),
);

it.effect("inspect output of the wrong shape is reported as unusable command output", () =>
  Effect.gen(function* () {
    const failure = yield* Effect.flip(pulling('{"RepoDigests": []}').pull);

    expect(failure).toMatchObject({
      reason: "UnexpectedShape",
    });
    expect(failure.message).toContain("Check that Docker is working");
    expect(failure.message).not.toContain("backend");
  }),
);

import { BunFileSystem } from "@effect/platform-bun";
import { Deferred, Effect, Fiber, FileSystem, Layer, Path, Result } from "effect";
import { expect, test } from "vite-plus/test";
import { formatDotenvValue, parseDotenv, readDotenv, updateDotenv } from "./dotenv.ts";

test("a value written to .env reads back unchanged", () => {
  const values = ["prod:happy-otter-123|eyJ2MiI6ImFiYyJ9", "Example Club <events@example.org>", ""];

  for (const value of values) {
    const formatted = Result.getOrThrow(formatDotenvValue(value));

    expect(parseDotenv(`NAME=${formatted}\n`).get("NAME")).toBe(value);
  }
});

test("a value that would break the .env file comes back as a classified failure", () => {
  const result = formatDotenvValue("line one\nline two");

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "ContainsNewline",
  });
});

test("a secret that cannot be saved is never printed in the error", () => {
  const secret = `it's-$ecret"`;
  const result = formatDotenvValue(secret);

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnquotableValue",
  });
  expect(Result.isFailure(result) && result.failure.message).not.toContain(secret);
});

type Files = FileSystem.FileSystem | Path.Path;

function withTempDirectory<A, E>(use: (directory: string) => Effect.Effect<A, E, Files>) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;

      return yield* use(yield* fs.makeTempDirectoryScoped({ prefix: "huia-dotenv-" }));
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(BunFileSystem.layer, Path.layer))),
  );
}

test("a missing .env file reads as empty", async () => {
  const values = await withTempDirectory((directory) => readDotenv(`${directory}/.env`));

  expect(values.size).toBe(0);
});

test("values written to a new .env file read back, in a private file and directory", async () => {
  await withTempDirectory((directory) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const file = `${directory}/huia/.env`;

      yield* updateDotenv(file, { KEPT: "yes", REMOVED: "soon" });
      yield* updateDotenv(file, { REMOVED: undefined });

      expect(yield* fs.readFileString(file)).toBe("KEPT=yes\n");
      expect((yield* fs.stat(file)).mode & 0o777).toBe(0o600);
      expect((yield* fs.stat(`${directory}/huia`)).mode & 0o777).toBe(0o700);
    }),
  );
});

test("reading a directory as a .env file reports the path and a classified reason", async () => {
  await withTempDirectory((directory) =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(readDotenv(directory));

      expect(failure).toMatchObject({
        operation: "readFile",
        reason: "Failed",
        file: directory,
      });
    }),
  );
});

test("a .env file under something that is not a directory reports the file and why", async () => {
  await withTempDirectory((directory) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const file = `${directory}/blocker/nested/.env`;

      yield* fs.writeFileString(`${directory}/blocker`, "");

      const failure = yield* Effect.flip(updateDotenv(file, { NAME: "value" }));

      expect(failure).toMatchObject({
        operation: "readFile",
        reason: "Failed",
        file,
        message: `Could not read ${file} because the system refused the request (ENOTDIR). Check that the path exists and is writable, then run the command again.`,
      });
    }),
  );
});

test("a path no file can have is a defect, not an expected failure", async () => {
  await expect(
    withTempDirectory((directory) => Effect.result(readDotenv(`${directory}/bad\0path`))),
  ).rejects.toThrow("null bytes");
});

test("a value that cannot be saved leaves the existing .env file untouched", async () => {
  await withTempDirectory((directory) =>
    Effect.gen(function* () {
      const file = `${directory}/.env`;

      yield* updateDotenv(file, { KEPT: "yes" });

      const failure = yield* Effect.flip(updateDotenv(file, { BROKEN: "a\nb" }));
      const values = yield* readDotenv(file);

      expect(failure._tag).toBe("DotenvValueError");
      expect(values.get("KEPT")).toBe("yes");
      expect(values.has("BROKEN")).toBe(false);
    }),
  );
});

test("an interruption while the .env file is being written waits for the whole file", async () => {
  await withTempDirectory((directory) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const file = `${directory}/.env`;
      const writing = yield* Deferred.make<void>();
      const release = yield* Deferred.make<void>();

      const slow = FileSystem.make({
        ...fs,
        writeFile: (target, data, options) =>
          Deferred.succeed(writing, undefined).pipe(
            Effect.andThen(Deferred.await(release)),
            Effect.andThen(fs.writeFile(target, data, options)),
          ),
      });

      const update = yield* Effect.forkChild(
        Effect.provideService(updateDotenv(file, { KEPT: "yes" }), FileSystem.FileSystem, slow),
      );

      yield* Deferred.await(writing);

      const interruption = yield* Effect.forkChild(Fiber.interrupt(update));

      yield* Effect.yieldNow;
      yield* Deferred.succeed(release, undefined);
      yield* Fiber.join(interruption);

      expect(yield* fs.readFileString(file)).toBe("KEPT=yes\n");
    }),
  );
});

import { Effect, FileSystem, Layer, Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { seedUsers } from "../../convex/dev/seedFixtures.ts";
import type { ConvexTarget } from "./convex.ts";
import { ConvexCli, convexCliTestLayer } from "./convexCli.ts";
import { LocalAuthSeedError, localAuthService, parseLocalAuthState } from "./localAuth.ts";
import { itemAt } from "../../shared/item-at-test-helper.ts";

const fixtureSubjects = Object.values(seedUsers).map(({ subject }) => subject);

afterEach(() => {
  vi.restoreAllMocks();
});

function convexPrinting(stdout: string) {
  return Layer.effect(
    ConvexCli,
    Effect.map(ConvexCli, (convex) => ({ ...convex, run: () => Effect.succeed(stdout) })),
  ).pipe(Layer.provide(convexCliTestLayer));
}

async function seededSubjects(
  target: ConvexTarget,
  convexLayer: Layer.Layer<ConvexCli>,
): Promise<string[]> {
  let seed = "";

  const files = FileSystem.layerNoop({
    makeDirectory: () => Effect.void,
    writeFileString: (_path, text) =>
      Effect.sync(() => {
        seed = text;
      }),
  });

  await Effect.runPromise(
    Effect.provide(
      localAuthService.prepare?.(target) ?? Effect.void,
      Layer.merge(convexLayer, files),
    ),
  );

  return Array.from(seed.matchAll(/"subject": "([^"]+)"/g), (match) => itemAt(match, 1));
}

test("an unseeded backend's users are added to the fixtures in the emulator's seed", async () => {
  const output = JSON.stringify({ users: [{ subject: "s1", email: "a@example.com" }] });

  expect(await seededSubjects({ kind: "local" }, convexPrinting(output))).toEqual([
    ...fixtureSubjects,
    "s1",
  ]);
});

test("a seeded backend's users replace the fixtures in the emulator's seed", async () => {
  const output = JSON.stringify({
    seeded: true,
    users: [{ subject: "s1", email: "a@example.com" }],
  });

  expect(await seededSubjects({ kind: "local" }, convexPrinting(output))).toEqual(["s1"]);
});

test("users that cannot be read leave the fixtures seeded, with a warning", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

  expect(await seededSubjects({ kind: "local" }, convexCliTestLayer)).toEqual(fixtureSubjects);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("seeding fixtures only for now"));
});

test("a seed file that cannot be written is reported", async () => {
  const failure = await Effect.runPromise(
    Effect.flip(
      localAuthService.prepare?.({ kind: "cloud", deployment: "dev:huia" }) ??
        Effect.die("no prepare step"),
    ).pipe(
      Effect.provide(
        Layer.merge(convexCliTestLayer, FileSystem.layerNoop({ makeDirectory: () => Effect.void })),
      ),
    ),
  );

  expect(failure).toBeInstanceOf(LocalAuthSeedError);
  expect(failure).toMatchObject({ operation: "writeSeed", reason: "WriteFailed" });
});

test("seeded users are read from the convex output", () => {
  const output = JSON.stringify({
    seeded: true,
    users: [{ subject: "s1", email: "a@example.com", name: "Ada Lovelace" }],
  });

  expect(parseLocalAuthState(output)).toEqual(
    Result.succeed({
      seeded: true,
      users: [{ subject: "s1", email: "a@example.com", name: "Ada Lovelace" }],
    }),
  );
});

test("output that is not JSON is reported as invalid", () => {
  const failure = Result.getOrThrow(Result.flip(parseLocalAuthState("Bundling...")));

  expect(failure).toBeInstanceOf(LocalAuthSeedError);
  expect(failure).toMatchObject({ operation: "readLocalUsers", reason: "InvalidOutput" });
});

test.each([
  ["a missing users list", { seeded: true }],
  ["a user without an email", { users: [{ subject: "s1" }] }],
])("output with %s is reported as invalid", (_name, output) => {
  const failure = Result.getOrThrow(Result.flip(parseLocalAuthState(JSON.stringify(output))));

  expect(failure).toBeInstanceOf(LocalAuthSeedError);
  expect(failure).toMatchObject({ reason: "InvalidOutput" });
  expect(failure.message).toContain("users list");
});

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { EnvLocalError, backUpEnvLocal, restoreEnvLocal } from "./envLocal.ts";

function checkout(envLocal?: string) {
  const directory = mkdtempSync(path.join(tmpdir(), "env-local-"));
  const file = path.join(directory, ".env.local");

  if (envLocal !== undefined) writeFileSync(file, envLocal);

  return { directory, file };
}

it.effect("restoring puts back the original .env.local and leaves no backup", () =>
  Effect.gen(function* () {
    const { directory, file } = checkout("CONVEX_DEPLOYMENT=anonymous:a\n");

    yield* backUpEnvLocal(directory);
    writeFileSync(file, "CONVEX_DEPLOYMENT=dev:b\n");
    yield* restoreEnvLocal(directory);

    expect(readFileSync(file, "utf8")).toBe("CONVEX_DEPLOYMENT=anonymous:a\n");
    expect(readdirSync(directory)).toEqual([".env.local"]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("restoring removes a .env.local that did not exist before", () =>
  Effect.gen(function* () {
    const { directory, file } = checkout();

    yield* backUpEnvLocal(directory);
    writeFileSync(file, "CONVEX_DEPLOYMENT=dev:b\n");
    yield* restoreEnvLocal(directory);

    expect(readdirSync(directory)).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("restoring without a backup leaves .env.local alone", () =>
  Effect.gen(function* () {
    const { directory, file } = checkout("A=1\n");

    yield* restoreEnvLocal(directory);

    expect(readFileSync(file, "utf8")).toBe("A=1\n");
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("a .env.local that cannot be restored keeps the backup and names the file", () =>
  Effect.gen(function* () {
    const { directory, file } = checkout();
    const backup = path.join(directory, ".env.local.dev-real-backup");
    mkdirSync(file);
    writeFileSync(backup, "A=1\n");

    const failure = yield* Effect.flip(restoreEnvLocal(directory));

    expect(failure).toBeInstanceOf(EnvLocalError);
    expect(failure).toMatchObject({ operation: "restoreEnvLocal", errorCode: "EISDIR" });
    expect(failure.message).toContain(file);
    expect(existsSync(backup)).toBe(true);
  }).pipe(Effect.provide(NodeServices.layer)),
);

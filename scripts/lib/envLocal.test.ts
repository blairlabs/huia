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
import { Effect } from "effect";
import type { FileSystem } from "effect";
import { expect, test } from "vite-plus/test";
import { EnvLocalError, backUpEnvLocal, restoreEnvLocal } from "./envLocal.ts";

const run = <A, E>(program: Effect.Effect<A, E, FileSystem.FileSystem>) =>
  Effect.runPromise(Effect.provide(program, NodeServices.layer));

function checkout(envLocal?: string) {
  const directory = mkdtempSync(path.join(tmpdir(), "env-local-"));
  const file = path.join(directory, ".env.local");

  if (envLocal !== undefined) writeFileSync(file, envLocal);

  return { directory, file };
}

test("restoring puts back the original .env.local and leaves no backup", async () => {
  const { directory, file } = checkout("CONVEX_DEPLOYMENT=anonymous:a\n");

  await run(backUpEnvLocal(directory));
  writeFileSync(file, "CONVEX_DEPLOYMENT=dev:b\n");
  await run(restoreEnvLocal(directory));

  expect(readFileSync(file, "utf8")).toBe("CONVEX_DEPLOYMENT=anonymous:a\n");
  expect(readdirSync(directory)).toEqual([".env.local"]);
});

test("restoring removes a .env.local that did not exist before", async () => {
  const { directory, file } = checkout();

  await run(backUpEnvLocal(directory));
  writeFileSync(file, "CONVEX_DEPLOYMENT=dev:b\n");
  await run(restoreEnvLocal(directory));

  expect(readdirSync(directory)).toEqual([]);
});

test("restoring without a backup leaves .env.local alone", async () => {
  const { directory, file } = checkout("A=1\n");

  await run(restoreEnvLocal(directory));

  expect(readFileSync(file, "utf8")).toBe("A=1\n");
});

test("a .env.local that cannot be restored keeps the backup and names the file", async () => {
  const { directory, file } = checkout();
  const backup = path.join(directory, ".env.local.dev-real-backup");
  mkdirSync(file);
  writeFileSync(backup, "A=1\n");

  const failure = await run(Effect.flip(restoreEnvLocal(directory)));

  expect(failure).toBeInstanceOf(EnvLocalError);
  expect(failure).toMatchObject({ operation: "restoreEnvLocal", errorCode: "EISDIR" });
  expect(failure.message).toContain(file);
  expect(existsSync(backup)).toBe(true);
});

import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BunFileSystem } from "@effect/platform-bun";
import { Effect } from "effect";
import type { FileSystem } from "effect";
import { beforeEach, expect, test, vi } from "vite-plus/test";

const root = mkdtempSync(path.join(tmpdir(), "huia-progress-"));

vi.stubEnv("HUIA_ROOT", root);

const { isFinished, markFinished } = await import("./progress.ts");

const file = path.join(root, "progress");

beforeEach(() => {
  rmSync(file, { force: true, recursive: true });
});

function runFiles<A, E>(program: Effect.Effect<A, E, FileSystem.FileSystem>) {
  return Effect.runPromise(Effect.provide(program, BunFileSystem.layer));
}

test("no step is finished before the progress file exists", async () => {
  expect(await runFiles(isFinished("site"))).toBe(false);
});

test("a finished step is recorded once, after the steps before it, in a private file", async () => {
  await runFiles(markFinished("site"));
  await runFiles(markFinished("convex"));
  await runFiles(markFinished("site"));

  expect(await runFiles(isFinished("convex"))).toBe(true);
  expect(readFileSync(file, "utf8")).toBe("site\nconvex\n");
  expect(statSync(file).mode & 0o777).toBe(0o600);
});

test("blank lines and spaces in the progress file are ignored", async () => {
  writeFileSync(file, " site \n\nconvex");

  expect(await runFiles(isFinished("site"))).toBe(true);
  expect(await runFiles(isFinished(""))).toBe(false);
});

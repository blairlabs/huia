import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { Effect, Result } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { syncEffect } from "./sync-repos.ts";

let directory = "";
let root = "";
let upstream = "";

function git(cwd: string, ...args: string[]): string {
  const { status, stdout, stderr } = spawnSync("git", args, { cwd, encoding: "utf8" });

  if (status !== 0) throw new Error(`git ${args.join(" ")} failed: ${stderr}`);

  return stdout.trim();
}

function createRepository(name: string, files: Readonly<Record<string, string>>): string {
  const repository = path.join(directory, name);
  mkdirSync(repository);
  git(repository, "init", "--quiet");
  writeFiles(repository, files);
  git(repository, "add", "--all");
  git(repository, "commit", "--quiet", "--message", "Initial");

  return repository;
}

function writeFiles(repository: string, files: Readonly<Record<string, string>>) {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(repository, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

function sync(options: { dryRun: boolean }) {
  return Effect.runPromise(
    Effect.result(syncEffect(root, options)).pipe(Effect.provide(NodeServices.layer)),
  );
}

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "sync-repos-"));
  const gitConfig = path.join(directory, "gitconfig");
  writeFileSync(
    gitConfig,
    [
      "[user]\n\tname = Test\n\temail = test@example.org",
      `[url "file://${path.join(directory, "upstream")}"]`,
      "\tinsteadOf = https://github.com/Effect-TS/effect.git\n",
    ].join("\n"),
  );
  vi.stubEnv("GIT_CONFIG_GLOBAL", gitConfig);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");

  upstream = createRepository("upstream", { "LLMS.md": "new docs\n", ".gitignore": "ignored\n" });
  git(upstream, "tag", "effect@1.2.3");
  root = createRepository("root", {
    ".gitignore": "node_modules\n",
    ".repos/effect/LLMS.md": "old docs\n",
    ".repos/effect/removed.md": "gone upstream\n",
  });
  writeFiles(root, { "node_modules/effect/package.json": '{"version":"1.2.3"}' });
  vi.spyOn(console, "log").mockReturnValue(undefined);
  vi.spyOn(console, "error").mockReturnValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(directory, { recursive: true });
});

test("the vendored files are replaced by the installed version's tag and committed", async () => {
  expect(Result.isSuccess(await sync({ dryRun: false }))).toBe(true);

  const commit = git(upstream, "rev-parse", "HEAD");

  expect(git(root, "rev-parse", "HEAD:.repos/effect")).toBe(
    git(upstream, "rev-parse", "HEAD^{tree}"),
  );
  expect(git(root, "log", "-1", "--format=%B")).toBe(
    `chore(repos): sync effect to effect@1.2.3\n\nUpstream: https://github.com/Effect-TS/effect.git ${commit}`,
  );
  expect(git(root, "status", "--porcelain")).toBe("");
  expect(readdirSync(path.join(root, ".repos"))).toEqual(["effect"]);
  expect(console.log).toHaveBeenLastCalledWith(
    `Committed .repos/effect at effect@1.2.3 (${commit.slice(0, 12)}).`,
  );
});

test("a snapshot that is already vendored makes no commit", async () => {
  await sync({ dryRun: false });
  const head = git(root, "rev-parse", "HEAD");

  expect(Result.isSuccess(await sync({ dryRun: false }))).toBe(true);
  expect(git(root, "rev-parse", "HEAD")).toBe(head);
  expect(console.log).toHaveBeenLastCalledWith("effect is already at effect@1.2.3.");
});

test("a dry run prints the clone command and changes nothing", async () => {
  expect(Result.isSuccess(await sync({ dryRun: true }))).toBe(true);
  expect(readFileSync(path.join(root, ".repos/effect/LLMS.md"), "utf8")).toBe("old docs\n");
  expect(console.log).toHaveBeenCalledExactlyOnceWith(
    "[dry-run] Would sync effect to effect@1.2.3 in .repos/effect via: git clone --quiet --depth=1 --no-tags --single-branch --branch=effect@1.2.3 https://github.com/Effect-TS/effect.git <temp>",
  );
});

test("vendored files with local changes are never replaced", async () => {
  writeFiles(root, { ".repos/effect/notes.md": "mine\n" });

  expect(await sync({ dryRun: false })).toMatchObject({
    failure: { operation: "ensureCleanTarget", reason: "DirtyTarget" },
  });
  expect(existsSync(path.join(root, ".repos/effect/notes.md"))).toBe(true);
});

test("a tag that upstream lacks keeps the vendored files and leaves no temporary checkout", async () => {
  git(upstream, "tag", "--delete", "effect@1.2.3");

  const result = await sync({ dryRun: false });

  expect(result).toMatchObject({
    failure: { operation: "runGit", reason: "CommandFailed", command: "clone", exitCode: 128 },
  });
  expect(Result.isFailure(result) && result.failure.message).toContain("effect@1.2.3 not found");
  expect(git(root, "status", "--porcelain")).toBe("");
  expect(readdirSync(path.join(root, ".repos"))).toEqual(["effect"]);
});

test("a repository whose .repos directory is read-only reports the failed step", async () => {
  chmodSync(path.join(root, ".repos"), 0o555);

  const result = await sync({ dryRun: false });
  chmodSync(path.join(root, ".repos"), 0o755);

  expect(result).toMatchObject({
    failure: { operation: "createTempDir" },
  });
  expect(Result.isFailure(result) && result.failure.message).toContain("EACCES");
});

test.each([
  ["is missing", undefined, "ReadFailed"],
  ["is not JSON", "{", "InvalidJson"],
  ["has no version", "{}", "MissingVersion"],
])("an installed Effect manifest that %s is reported", async (_name, manifest, reason) => {
  const file = path.join(root, "node_modules/effect/package.json");

  if (manifest === undefined) rmSync(file);
  else writeFileSync(file, manifest);

  expect(await sync({ dryRun: false })).toMatchObject({
    failure: { operation: "resolveRef", reason },
  });
});

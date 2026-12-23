import { spawnSync } from "node:child_process";
import {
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
import { syncRepos } from "./sync-repos.ts";

let directory = "";
let root = "";
let effectUpstream = "";
let alchemyUpstream = "";

const ALCHEMY_REF = "v3.4.5";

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
    Effect.result(syncRepos(root, options)).pipe(Effect.provide(NodeServices.layer)),
  );
}

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "sync-repos-"));
  const gitConfig = path.join(directory, "gitconfig");
  writeFileSync(
    gitConfig,
    [
      "[user]\n\tname = Test\n\temail = test@example.org",
      `[url "file://${path.join(directory, "effect")}"]`,
      "\tinsteadOf = https://github.com/Effect-TS/effect.git",
      `[url "file://${path.join(directory, "alchemy")}"]`,
      "\tinsteadOf = https://github.com/alchemy-run/alchemy.git\n",
    ].join("\n"),
  );
  vi.stubEnv("GIT_CONFIG_GLOBAL", gitConfig);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");

  effectUpstream = createRepository("effect", {
    "LLMS.md": "new docs\n",
    ".gitignore": "ignored\n",
  });
  git(effectUpstream, "tag", "effect@1.2.3");
  alchemyUpstream = createRepository("alchemy", { "AGENTS.md": "alchemy docs\n" });
  git(alchemyUpstream, "tag", ALCHEMY_REF);
  root = createRepository("root", {
    ".gitignore": "node_modules\n",
    ".repos/effect/LLMS.md": "old docs\n",
    ".repos/effect/removed.md": "gone upstream\n",
  });
  writeFiles(root, {
    "node_modules/effect/package.json": '{"version":"1.2.3"}',
    "node_modules/alchemy/package.json": '{"version":"3.4.5"}',
  });
  vi.spyOn(console, "log").mockReturnValue(undefined);
  vi.spyOn(console, "error").mockReturnValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(directory, { recursive: true });
});

test("each repository's vendored files are replaced by its upstream tag and committed", async () => {
  expect(Result.isSuccess(await sync({ dryRun: false }))).toBe(true);

  const effectCommit = git(effectUpstream, "rev-parse", "HEAD");
  const alchemyCommit = git(alchemyUpstream, "rev-parse", "HEAD");

  expect(git(root, "rev-parse", "HEAD:.repos/effect")).toBe(
    git(effectUpstream, "rev-parse", "HEAD^{tree}"),
  );
  expect(git(root, "rev-parse", "HEAD:.repos/alchemy")).toBe(
    git(alchemyUpstream, "rev-parse", "HEAD^{tree}"),
  );
  expect(git(root, "log", "-1", "--format=%B", "HEAD~1")).toBe(
    `chore(repos): sync effect to effect@1.2.3\n\nUpstream: https://github.com/Effect-TS/effect.git ${effectCommit}`,
  );
  expect(git(root, "log", "-1", "--format=%B")).toBe(
    `chore(repos): sync alchemy to ${ALCHEMY_REF}\n\nUpstream: https://github.com/alchemy-run/alchemy.git ${alchemyCommit}`,
  );
  expect(git(root, "status", "--porcelain")).toBe("");
  expect(readdirSync(path.join(root, ".repos"))).toEqual(["alchemy", "effect"]);
  expect(console.log).toHaveBeenCalledWith(
    `Committed .repos/effect at effect@1.2.3 (${effectCommit.slice(0, 12)}).`,
  );
  expect(console.log).toHaveBeenLastCalledWith(
    `Committed .repos/alchemy at ${ALCHEMY_REF} (${alchemyCommit.slice(0, 12)}).`,
  );
});

test("upstream submodules are left out of the vendored files", async () => {
  const expectedTree = git(alchemyUpstream, "rev-parse", "HEAD^{tree}");
  const submodule = `160000,${git(effectUpstream, "rev-parse", "HEAD")},submodules/other`;
  git(alchemyUpstream, "update-index", "--add", "--cacheinfo", submodule);
  git(alchemyUpstream, "commit", "--quiet", "--message", "Add submodule");
  git(alchemyUpstream, "tag", "--force", ALCHEMY_REF);

  expect(Result.isSuccess(await sync({ dryRun: false }))).toBe(true);
  expect(git(root, "rev-parse", "HEAD:.repos/alchemy")).toBe(expectedTree);
});

test("snapshots that are already vendored make no commit", async () => {
  await sync({ dryRun: false });
  const head = git(root, "rev-parse", "HEAD");

  expect(Result.isSuccess(await sync({ dryRun: false }))).toBe(true);
  expect(git(root, "rev-parse", "HEAD")).toBe(head);
  expect(console.log).toHaveBeenCalledWith("effect is already at effect@1.2.3.");
  expect(console.log).toHaveBeenLastCalledWith(`alchemy is already at ${ALCHEMY_REF}.`);
});

test("a dry run prints the clone commands and changes nothing", async () => {
  expect(Result.isSuccess(await sync({ dryRun: true }))).toBe(true);
  expect(readFileSync(path.join(root, ".repos/effect/LLMS.md"), "utf8")).toBe("old docs\n");
  expect(readdirSync(path.join(root, ".repos"))).toEqual(["effect"]);
  expect(vi.mocked(console.log).mock.calls).toEqual([
    [
      "[dry-run] Would sync effect to effect@1.2.3 in .repos/effect via: git clone --quiet --depth=1 --no-tags --single-branch --branch=effect@1.2.3 https://github.com/Effect-TS/effect.git <temp>",
    ],
    [
      `[dry-run] Would sync alchemy to ${ALCHEMY_REF} in .repos/alchemy via: git clone --quiet --depth=1 --no-tags --single-branch --branch=${ALCHEMY_REF} https://github.com/alchemy-run/alchemy.git <temp>`,
    ],
  ]);
});

test.each(["effect", "alchemy"])("%s files with local changes are never replaced", async (name) => {
  const notes = `.repos/${name}/notes.md`;
  writeFiles(root, { [notes]: "mine\n" });

  expect(await sync({ dryRun: false })).toMatchObject({
    failure: { operation: "ensureCleanTarget", reason: "DirtyTarget", prefix: `.repos/${name}` },
  });
  expect(existsSync(path.join(root, notes))).toBe(true);
});

test("a tag that upstream lacks keeps the vendored files and leaves no temporary checkout", async () => {
  git(effectUpstream, "tag", "--delete", "effect@1.2.3");

  const result = await sync({ dryRun: false });

  expect(result).toMatchObject({
    failure: { operation: "runGit", reason: "CommandFailed", command: "clone", exitCode: 128 },
  });
  expect(Result.isFailure(result) && result.failure.message).toContain("effect@1.2.3 not found");
  expect(git(root, "status", "--porcelain")).toBe("");
  expect(readdirSync(path.join(root, ".repos"))).toEqual(["effect"]);
});

test.each([
  ["effect", "is missing", undefined, "ReadFailed"],
  ["effect", "is not JSON", "{", "InvalidJson"],
  ["effect", "has no version", "{}", "MissingVersion"],
  ["alchemy", "is missing", undefined, "ReadFailed"],
])("an installed %s manifest that %s is reported", async (name, _fault, manifest, reason) => {
  const file = path.join(root, "node_modules", name, "package.json");

  if (manifest === undefined) rmSync(file);
  else writeFileSync(file, manifest);

  expect(await sync({ dryRun: false })).toMatchObject({
    failure: { operation: "resolveRef", reason },
  });
});

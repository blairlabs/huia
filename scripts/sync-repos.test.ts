import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { layer } from "@effect/vitest";
import { Effect, Result } from "effect";
import { afterEach, beforeEach, expect, vi } from "vite-plus/test";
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
  return Effect.result(syncRepos(root, options));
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

layer(NodeServices.layer, { excludeTestServices: true })((it) => {
  it.effect(
    "each repository's vendored files are replaced by its upstream tag and committed once",
    () =>
      Effect.gen(function* () {
        expect(Result.isSuccess(yield* sync({ dryRun: false }))).toBe(true);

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

        const head = git(root, "rev-parse", "HEAD");

        expect(Result.isSuccess(yield* sync({ dryRun: false }))).toBe(true);
        expect(git(root, "rev-parse", "HEAD")).toBe(head);
        expect(console.log).toHaveBeenCalledWith("effect is already at effect@1.2.3.");
        expect(console.log).toHaveBeenLastCalledWith(`alchemy is already at ${ALCHEMY_REF}.`);
      }),
  );

  it.effect("upstream submodules are left out of the vendored files", () =>
    Effect.gen(function* () {
      const expectedTree = git(alchemyUpstream, "rev-parse", "HEAD^{tree}");
      const submodule = `160000,${git(effectUpstream, "rev-parse", "HEAD")},submodules/other`;
      git(alchemyUpstream, "update-index", "--add", "--cacheinfo", submodule);
      git(alchemyUpstream, "commit", "--quiet", "--message", "Add submodule");
      git(alchemyUpstream, "tag", "--force", ALCHEMY_REF);

      expect(Result.isSuccess(yield* sync({ dryRun: false }))).toBe(true);
      expect(git(root, "rev-parse", "HEAD:.repos/alchemy")).toBe(expectedTree);
    }),
  );

  it.effect("a dry run prints the clone commands and changes nothing", () =>
    Effect.gen(function* () {
      expect(Result.isSuccess(yield* sync({ dryRun: true }))).toBe(true);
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
    }),
  );

  it.effect("vendored files with local changes are never replaced", () =>
    Effect.gen(function* () {
      const notes = ".repos/effect/notes.md";
      writeFiles(root, { [notes]: "mine\n" });

      expect(yield* sync({ dryRun: false })).toMatchObject({
        failure: {
          operation: "ensureCleanTarget",
          reason: "DirtyTarget",
          prefix: ".repos/effect",
        },
      });
      expect(existsSync(path.join(root, notes))).toBe(true);
    }),
  );

  it.effect("vendored files linked from the main checkout are never replaced", () =>
    Effect.gen(function* () {
      const shared = path.join(directory, "main-checkout-repos");
      renameSync(path.join(root, ".repos"), shared);
      symlinkSync(shared, path.join(root, ".repos"));

      expect(yield* sync({ dryRun: false })).toMatchObject({
        failure: { operation: "ensureOwnTarget", reason: "LinkedTarget", prefix: ".repos/effect" },
      });
      expect(readFileSync(path.join(shared, "effect/LLMS.md"), "utf8")).toBe("old docs\n");
      expect(readdirSync(shared)).toEqual(["effect"]);
    }),
  );

  it.effect(
    "a tag that upstream lacks keeps the vendored files and leaves no temporary checkout",
    () =>
      Effect.gen(function* () {
        git(effectUpstream, "tag", "--delete", "effect@1.2.3");

        const result = yield* sync({ dryRun: false });

        expect(result).toMatchObject({
          failure: {
            operation: "runGit",
            reason: "CommandFailed",
            command: "clone",
            exitCode: 128,
          },
        });
        expect(Result.isFailure(result) && result.failure.message).toContain(
          "effect@1.2.3 not found",
        );
        expect(git(root, "status", "--porcelain")).toBe("");
        expect(readdirSync(path.join(root, ".repos"))).toEqual(["effect"]);
      }),
  );

  it.effect.each([
    ["is missing", undefined, "ReadFailed"],
    ["is not JSON", "{", "InvalidJson"],
    ["has no version", "{}", "MissingVersion"],
  ] as const)("an installed effect manifest that %s is reported", ([_fault, manifest, reason]) =>
    Effect.gen(function* () {
      const file = path.join(root, "node_modules/effect/package.json");

      if (manifest === undefined) rmSync(file);
      else writeFileSync(file, manifest);

      expect(yield* sync({ dryRun: false })).toMatchObject({
        failure: { operation: "resolveRef", reason },
      });
    }),
  );
});

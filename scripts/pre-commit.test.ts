// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

const hookPath = path.resolve(import.meta.dirname, "../.githooks/pre-commit");
const bashPath = existsSync("/bin/bash") ? "/bin/bash" : "bash";
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const recordPnpmCall = 'printf \'%s\\n\' "$*" >> "$PNPM_LOG"\n';

const vpRejectingIgnoredOnlyTargets = `${recordPnpmCall}case " $* " in
  *" --no-error-on-unmatched-pattern "*) exit 0 ;;
  *) echo "Expected at least one target file. All matched files may have been excluded by ignore rules." >&2; exit 2 ;;
esac
`;

function createRepo(fakePnpm = recordPnpmCall) {
  const root = mkdtempSync(path.join(tmpdir(), "pre-commit-hook-"));
  tempDirs.push(root);

  const repo = path.join(root, "repo");
  const bin = path.join(root, "bin");
  const log = path.join(root, "pnpm.log");
  mkdirSync(repo);
  mkdirSync(bin);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    PNPM_LOG: log,
  };

  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repo, encoding: "utf8", env });

  git("init", "-q");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  git("config", "commit.gpgsign", "false");

  writeFileSync(path.join(bin, "pnpm"), `#!/usr/bin/env bash\n${fakePnpm}`);
  chmodSync(path.join(bin, "pnpm"), 0o755);

  const writeAndStage = (relativePath: string, content: string) => {
    const filePath = path.join(repo, relativePath);
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, content);
    git("add", relativePath);
  };

  const runHook = () =>
    spawnSync(bashPath, [hookPath], {
      cwd: repo,
      encoding: "utf8",
      env,
    });

  const pnpmCalls = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .filter((line) => line !== "")
      : [];

  return { repo, writeAndStage, runHook, pnpmCalls };
}

describe(".githooks/pre-commit", () => {
  it("exits cleanly on an Astro-only staged commit", () => {
    const { writeAndStage, runHook, pnpmCalls } = createRepo();
    writeAndStage("site/src/pages/index.astro", "---\n---\n<h1>Huia</h1>\n");

    const result = runHook();

    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(pnpmCalls()).toEqual([]);
  });

  it("exits cleanly when only skipped generated files are staged", () => {
    const { writeAndStage, runHook, pnpmCalls } = createRepo();
    writeAndStage("convex/_generated/api.d.ts", "export {};\n");
    writeAndStage("src/routeTree.gen.ts", "export {};\n");

    const result = runHook();

    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(pnpmCalls()).toEqual([]);
  });

  it("ignores vendored files under .repos", () => {
    const { writeAndStage, runHook, pnpmCalls } = createRepo();
    writeAndStage(".repos/effect/packages/effect/src/Result.ts", "export const x = 1;\n");

    const result = runHook();

    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(pnpmCalls()).toEqual([]);
  });

  it("checks only supported files in a mixed Astro and TypeScript commit", () => {
    const { writeAndStage, runHook, pnpmCalls } = createRepo();
    writeAndStage("site/src/pages/index.astro", "---\n---\n<h1>Huia</h1>\n");
    writeAndStage("src/example.ts", "export const value = 1;\n");

    const result = runHook();

    expect(result.status).toBe(0);
    expect(pnpmCalls()).toEqual([
      "exec vp fmt --check --no-error-on-unmatched-pattern src/example.ts",
      "exec effect-tsgo vp lint --deny-warnings --no-error-on-unmatched-pattern src/example.ts",
    ]);
  });

  it("lets vp skip staged files its config ignores", () => {
    const { writeAndStage, runHook } = createRepo(vpRejectingIgnoredOnlyTargets);
    writeAndStage("tools/oxlint/anti-slop/index.ts", "export const rules = {};\n");

    const result = runHook();

    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("formats non-code supported files without running lint", () => {
    const { writeAndStage, runHook, pnpmCalls } = createRepo();
    writeAndStage("README.md", "# Huia\n");

    const result = runHook();

    expect(result.status).toBe(0);
    expect(pnpmCalls()).toEqual(["exec vp fmt --check --no-error-on-unmatched-pattern README.md"]);
  });

  it("rejects supported files with unstaged changes", () => {
    const { repo, writeAndStage, runHook, pnpmCalls } = createRepo();
    writeAndStage("src/example.ts", "export const value = 1;\n");
    writeFileSync(path.join(repo, "src/example.ts"), "export const value = 2;\n");

    const result = runHook();

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("src/example.ts");
    expect(pnpmCalls()).toEqual([]);
  });
});

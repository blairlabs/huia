// @vitest-environment node
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

const scriptPath = path.resolve(import.meta.dirname, "setup-worktree.sh");
const gitignorePath = path.resolve(import.meta.dirname, "../.gitignore");
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A main checkout with a vendored `.repos` file and this repository's setup script and `.gitignore`, a stub `pnpm`, and a linked worktree. */
function createCheckouts() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "setup-worktree-")));
  tempDirs.push(root);

  const main = path.join(root, "main");
  const linked = path.join(root, "linked");
  const bin = path.join(root, "bin");
  mkdirSync(path.join(main, "scripts"), { recursive: true });
  mkdirSync(path.join(main, ".repos/effect"), { recursive: true });
  mkdirSync(bin);
  writeFileSync(path.join(bin, "pnpm"), "#!/usr/bin/env bash\nexit 0\n");
  chmodSync(path.join(bin, "pnpm"), 0o755);
  copyFileSync(scriptPath, path.join(main, "scripts/setup-worktree.sh"));
  copyFileSync(gitignorePath, path.join(main, ".gitignore"));
  writeFileSync(path.join(main, ".repos/effect/LLMS.md"), "docs\n");

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    PATH: `${bin}:${process.env.PATH ?? ""}`,
  };

  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.email=test@example.com", "-c", "user.name=Test", ...args], {
      cwd,
      encoding: "utf8",
      env,
    }).trim();

  git(main, "init", "-q", "--initial-branch=main");
  git(main, "add", "--all");
  git(main, "commit", "-q", "-m", "Initial");
  git(main, "worktree", "add", "-q", "-b", "feature", linked);

  const setup = (cwd: string) =>
    execFileSync("bash", ["scripts/setup-worktree.sh"], { cwd, encoding: "utf8", env });

  return { main, linked, git, setup };
}

describe("setup-worktree.sh", () => {
  it("links a linked worktree's .repos to the main checkout's and leaves git status clean", () => {
    const { main, linked, git, setup } = createCheckouts();

    setup(linked);

    expect(lstatSync(path.join(linked, ".repos")).isSymbolicLink()).toBe(true);
    expect(readlinkSync(path.join(linked, ".repos"))).toBe(path.join(main, ".repos"));
    expect(readFileSync(path.join(linked, ".repos/effect/LLMS.md"), "utf8")).toBe("docs\n");
    expect(git(linked, "status", "--porcelain")).toBe("");
    expect(git(linked, "ls-files", "-t", "--", ".repos")).toBe("S .repos/effect/LLMS.md");

    git(main, "switch", "-q", "-c", "sync");
    writeFileSync(path.join(main, ".repos/effect/LLMS.md"), "new docs\n");
    git(main, "commit", "-q", "-a", "-m", "Sync");
    git(main, "switch", "-q", "main");
    git(linked, "merge", "-q", "sync");

    expect(git(linked, "show", "HEAD:.repos/effect/LLMS.md")).toBe("new docs");
    expect(readFileSync(path.join(main, ".repos/effect/LLMS.md"), "utf8")).toBe("docs\n");
    expect(git(linked, "status", "--porcelain")).toBe("");
    expect(git(main, "status", "--porcelain")).toBe("");
  });

  it("keeps a linked worktree's own .repos when the main checkout has none", () => {
    const { main, linked, git, setup } = createCheckouts();
    rmSync(path.join(main, ".repos"), { recursive: true });

    setup(linked);

    expect(lstatSync(path.join(linked, ".repos")).isDirectory()).toBe(true);
    expect(git(linked, "ls-files", "-t", "--", ".repos")).toBe("H .repos/effect/LLMS.md");
  });

  it("leaves the main checkout's .repos alone", () => {
    const { main, git, setup } = createCheckouts();

    setup(main);

    expect(lstatSync(path.join(main, ".repos")).isDirectory()).toBe(true);
    expect(existsSync(path.join(main, ".repos/effect/LLMS.md"))).toBe(true);
    expect(git(main, "status", "--porcelain")).toBe("");
    expect(git(main, "ls-files", "-t", "--", ".repos")).toBe("H .repos/effect/LLMS.md");
  });
});

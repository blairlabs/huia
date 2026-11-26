// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

const script = path.resolve(import.meta.dirname, "../../scripts/verify-release-commit.sh");

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function fixture(ciPassed: number | string) {
  const root = mkdtempSync(path.join(tmpdir(), "verify-release-"));
  const origin = path.join(root, "origin");
  const work = path.join(root, "work");
  const bin = path.join(root, "bin");
  git(root, "init", "--bare", "--initial-branch=main", origin);
  git(root, "clone", origin, work);
  git(work, "config", "user.email", "t@example.com");
  git(work, "config", "user.name", "t");
  git(work, "config", "commit.gpgsign", "false");
  git(work, "commit", "--allow-empty", "-m", "on main");
  git(work, "push", "origin", "main");
  const onMain = git(work, "rev-parse", "HEAD");
  git(work, "checkout", "-b", "feature");
  git(work, "commit", "--allow-empty", "-m", "off main");
  const offMain = git(work, "rev-parse", "HEAD");

  mkdirSync(bin);
  writeFileSync(path.join(bin, "gh"), `#!/usr/bin/env bash\necho ${ciPassed}\n`);
  chmodSync(path.join(bin, "gh"), 0o755);

  const run = (sha: string) =>
    spawnSync("bash", [script, sha], {
      cwd: work,
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: "o/r" },
    });

  return { onMain, offMain, run };
}

describe("verify-release-commit.sh", () => {
  it("accepts a commit on main with passing CI", () => {
    const { onMain, run } = fixture(1);

    expect(run(onMain).status).toBe(0);
  });

  it("rejects a commit that is not an ancestor of main", () => {
    const { offMain, run } = fixture(1);
    const result = run(offMain);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("not an ancestor");
  });

  it("rejects a commit on main without a successful CI run", () => {
    const { onMain, run } = fixture(0);
    const result = run(onMain);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("CI has not succeeded");
  });

  it("fails closed when the CI query returns no number", () => {
    const { onMain, run } = fixture("");

    expect(run(onMain).status).toBe(1);
  });
});

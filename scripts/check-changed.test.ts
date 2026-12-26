// @vitest-environment node
import { execFileSync, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vite-plus/test";
import { itemAt } from "../shared/item-at-test-helper.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const PACKAGES = ["effect", "@effect"] as const;
const WAIT = { timeout: 20_000, interval: 50 };

/** Records the group of each step, then leaves a grandchild running, as vitest does with its workers. */
const HANGING_STEP = 'echo $$ >> "$LOG"; sleep 300 & wait';

const LANDING_INSTALL = "-C site install --frozen-lockfile --prefer-offline";

/** Each test runs the script in its own repository, which holds the lock, so they run at once. */
const FIXTURES = mkdtempSync(path.join(tmpdir(), "check-changed-"));
const children: ChildProcess[] = [];

afterAll(() => {
  for (const child of children) child.kill("SIGKILL");

  rmSync(FIXTURES, { recursive: true });
});

/** Copies the script, and any `base` files, into its own repository, which holds the lock, so no test meets a real run, with its own temporary directory. Inherited `GIT_*` variables are dropped, because a Git hook sets `GIT_DIR` to the caller's repository. */
function createRepo(pnpm: string, base: Readonly<Record<string, string>> = {}) {
  const root = mkdtempSync(path.join(FIXTURES, "case-"));
  const repo = path.join(root, "repo");
  const bin = path.join(root, "bin");
  const temp = path.join(root, "tmp");
  const log = path.join(root, "log");

  for (const directory of [bin, temp, path.join(repo, "node_modules"), path.join(repo, "shared")]) {
    mkdirSync(directory, { recursive: true });
  }

  cpSync(path.join(ROOT, "scripts"), path.join(repo, "scripts"), { recursive: true });
  cpSync(path.join(ROOT, "shared/json.ts"), path.join(repo, "shared/json.ts"));

  for (const name of PACKAGES) {
    symlinkSync(path.join(ROOT, "node_modules", name), path.join(repo, "node_modules", name));
  }

  writeFileSync(path.join(repo, "package.json"), '{"type":"module"}');
  mkdirSync(path.join(repo, "docs"));
  writeFileSync(path.join(repo, "docs/guide.md"), "# Guide\n");
  writeFileSync(path.join(repo, ".gitignore"), "node_modules\n");
  writeFileSync(path.join(bin, "pnpm"), `#!/bin/sh\n${pnpm}\n`);
  chmodSync(path.join(bin, "pnpm"), 0o755);
  writeFileSync(log, "");

  for (const [file, content] of Object.entries(base)) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), content);
  }

  const inherited = Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"));

  const env: NodeJS.ProcessEnv = {
    ...Object.fromEntries(inherited),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    TMPDIR: temp,
    LOG: log,
    CHECK_CHANGED_CONCURRENCY: "2",
    CHECK_CHANGED_TIMEOUT: "60",
  };

  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, env });

  git("init", "-q");
  git("add", ".");
  git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-q",
    "-m",
    "base",
  );

  const script = path.join(repo, "scripts/check-changed.ts");

  const start = (args: readonly string[] = ["HEAD"], overrides: NodeJS.ProcessEnv = {}) => {
    const child = spawn(process.execPath, [script, ...args], {
      env: { ...env, ...overrides },
      stdio: "pipe",
    });

    children.push(child);
    let stdout = "";
    let stderr = "";
    let output = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
      output += chunk;
    });

    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
      output += chunk;
    });

    const exited = new Promise<number | null>((resolve) => {
      child.on("close", (code) => resolve(code));
    });

    return {
      child,
      exited,
      output: () => output,
      result: async () => ({ status: await exited, stdout, stderr }),
    };
  };

  return {
    root: repo,
    temp,
    lock: path.join(repo, ".git/huia-check-changed.lock"),
    cached: () => existsSync(path.join(repo, "node_modules/.cache/check-changed/result.json")),
    lastLog: () =>
      readFileSync(path.join(repo, "node_modules/.cache/check-changed/last.log"), "utf8"),
    write: (file: string, content: string) => writeFileSync(path.join(repo, file), content),
    logged: () =>
      readFileSync(log, "utf8")
        .split("\n")
        .filter((line) => line !== ""),
    run: (args?: readonly string[], overrides?: NodeJS.ProcessEnv) =>
      start(args, overrides).result(),
    start,
  };
}

/** Zombies do not count: they are dead, but stay listed until something reaps them. */
function groupIsRunning(group: string): boolean {
  return execFileSync("ps", ["-A", "-o", "pgid=,stat="], { encoding: "utf8" })
    .split("\n")
    .map((line) => line.trim().split(/\s+/u))
    .some(([pgid, state]) => pgid === group && !state?.startsWith("Z"));
}

describe.concurrent("check:changed", () => {
  it("a passing run is cached until a file changes", async () => {
    const repo = createRepo('echo "$3 $4" >> "$LOG"');
    repo.write("NOTES.md", "one\n");

    const first = await repo.run();

    expect(first).toMatchObject({ status: 0, stderr: "" });
    expect(first.stdout).toContain("check:changed: 1 files since ");
    expect(first.stdout).toMatch(/^> format \(1 files\) {2}pass {2}\d+\.\ds$/mu);
    expect(first.stdout).toContain("  skipped  tests: documentation only");
    expect(repo.logged()).toEqual(["vp fmt"]);
    expect(repo.cached()).toBe(true);

    const second = await repo.run();

    expect(second.status).toBe(0);
    expect(second.stdout).toMatch(
      /^Nothing changed since the last passing run\.\n\ncheck:changed summary\n/u,
    );
    expect(repo.logged()).toHaveLength(1);

    repo.write("NOTES.md", "two\n");

    expect((await repo.run()).stdout).toContain("> format (1 files)  pass");
    expect(repo.logged()).toHaveLength(2);
  });

  it("a failed run is replayed until a file changes or --force is passed, and its full output is saved", async () => {
    const repo = createRepo('echo "$3 $4" >> "$LOG"; echo "broken in NOTES.md"; exit 1');
    repo.write("NOTES.md", "one\n");

    const first = await repo.run();

    expect(first.status).toBe(1);
    expect(first.stdout).toContain("\nFull output: node_modules/.cache/check-changed/last.log\n");
    expect(repo.lastLog()).toMatch(
      /^check:changed: 1 files since \w+\n\[format \(1 files\)\] broken in NOTES\.md\n> format \(1 files\) {2}FAIL {2}\d+\.\ds\n\ncheck:changed summary\n {2}FAIL {2}format/u,
    );
    expect(repo.logged()).toEqual(["vp fmt"]);

    const replayed = await repo.run();

    expect(replayed.status).toBe(1);
    expect(replayed.stdout).toMatch(
      /^Nothing changed since the last failing run; its failed steps were:\n\n\[format \(1 files\)\] broken in NOTES\.md\n> format \(1 files\) {2}FAIL .*\n\ncheck:changed summary\n/u,
    );
    expect(replayed.stdout).toMatch(
      /check:changed: inputs unchanged since this failure; fix something or pass --force to re-run\.\n$/u,
    );
    expect(repo.logged()).toHaveLength(1);

    expect((await repo.run(["HEAD", "--force"])).stdout).toContain("> format (1 files)  FAIL");
    expect(repo.logged()).toHaveLength(2);

    repo.write("NOTES.md", "two\n");

    expect((await repo.run()).stdout).toContain("> format (1 files)  FAIL");
    expect(repo.logged()).toHaveLength(3);
  });

  it("a run during which a file is added is not cached", async () => {
    const repo = createRepo('echo "$3 $4" >> "$LOG"; echo new > ADDED.md; exit 1');
    repo.write("NOTES.md", "one\n");

    const first = await repo.run();

    expect(first.status).toBe(1);
    expect(first.stdout).toContain("  failure not cached: files changed during the run\n");
    expect(repo.cached()).toBe(false);
  });

  it.each([
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129],
  ] as const)("%s stops every step, frees the lock and exits %i", async (signal, code) => {
    const repo = createRepo(HANGING_STEP);
    repo.write("example.ts", "export const value = 1;\n");
    const run = repo.start();
    await vi.waitFor(() => expect(repo.logged()).toHaveLength(2), WAIT);

    expect(repo.logged().filter(groupIsRunning)).toHaveLength(2);
    expect(existsSync(repo.lock)).toBe(true);

    run.child.kill(signal);

    expect(await run.exited).toBe(code);
    expect(repo.logged()).toHaveLength(2);
    expect(repo.logged().filter(groupIsRunning)).toEqual([]);
    expect(existsSync(repo.lock)).toBe(false);
    expect(readdirSync(repo.temp)).toEqual([]);
  });

  it("a run waits for the one holding the lock, then checks", async () => {
    const repo = createRepo("exit 0");
    repo.write("NOTES.md", "one\n");
    writeFileSync(repo.lock, JSON.stringify({ pid: process.pid, label: "/other/worktree" }));

    const run = repo.start();
    await vi.waitFor(() => expect(run.output()).toContain("waiting for the run in"), WAIT);

    expect(run.output()).toContain(
      `check:changed: waiting for the run in /other/worktree (pid ${process.pid}); two at once exhaust memory.\n`,
    );
    expect(run.output()).not.toContain("> format");

    rmSync(repo.lock);

    expect(await run.exited).toBe(0);
    expect(run.output()).toContain("> format (1 files)  pass");
    expect(existsSync(repo.lock)).toBe(false);
  });

  it("a failed run writes all its output before it exits, even to a slow reader", async () => {
    const repo = createRepo(
      `yes 'a line of output that fills the pipe' | head -n 20000; echo done >> "$LOG"; exit 1`,
    );

    repo.write("NOTES.md", "one\n");
    const run = repo.start();
    run.child.stdout.pause();

    await vi.waitUntil(() => repo.logged().includes("done"), WAIT);

    await new Promise((resolve) => {
      setTimeout(resolve, 1000);
    });
    run.child.stdout.resume();

    expect(await run.exited).toBe(1);
    expect(run.output()).toContain("  FAIL  format (1 files)");
  });

  it("a directory replaced by a file is checked without its deleted files", async () => {
    const repo = createRepo('echo "$*" >> "$LOG"');
    rmSync(path.join(repo.root, "docs"), { recursive: true });
    repo.write("docs", "now a file\n");

    const result = await repo.run();

    expect(result).toMatchObject({ status: 0, stderr: "" });
    expect(repo.logged()).toEqual(["--silent exec fallow dead-code"]);
  });

  it("a changed module that a script imports also runs every script test, since they start the script as a process", async () => {
    const repo = createRepo('echo "$*" >> "$LOG"');
    repo.write("shared/json.ts", `${readFileSync(path.join(ROOT, "shared/json.ts"), "utf8")}\n`);

    const result = await repo.run();

    expect(result).toMatchObject({ status: 0, stderr: "" });
    expect(result.stdout).toContain("> test (tests related to 1 changed files)  pass");

    const testRun = itemAt(
      repo.logged().filter((line) => line.includes(" vp test ")),
      0,
    );

    expect(testRun).toMatch(/^--silent exec vp test related --run --passWithNoTests /u);
    expect(testRun.split(" ")).toEqual(
      expect.arrayContaining(["shared/json.ts", "scripts/pre-commit.test.ts"]),
    );
  });

  it("a stylesheet-only change runs the tests that import it, its sibling test and every test that reads it", async () => {
    const repo = createRepo('echo "$*" >> "$LOG"', {
      "src/styles.css": ".a {}\n",
      "src/styles.test.ts": "export {};\n",
      "src/theme.test.ts": 'export const read = "../styles.css";\n',
      "src/other.test.ts": "export {};\n",
    });

    repo.write("src/styles.css", ".b {}\n");

    expect(await repo.run()).toMatchObject({ status: 0, stderr: "" });
    expect(repo.logged()).toContain(
      "--silent exec vp test related --run --passWithNoTests scripts/check-changed.test.ts src/styles.css src/styles.test.ts src/theme.test.ts",
    );
  });

  it("a changed script also runs every script test, since they start scripts as processes", async () => {
    const repo = createRepo('echo "$*" >> "$LOG"');
    const budget = path.join(ROOT, "scripts/lib/stepBudget.ts");
    repo.write("scripts/lib/stepBudget.ts", `${readFileSync(budget, "utf8")}\n`);

    expect(await repo.run()).toMatchObject({ status: 0, stderr: "" });

    const testRun = itemAt(
      repo.logged().filter((line) => line.includes(" vp test ")),
      0,
    );

    expect(testRun).toMatch(/^--silent exec vp test related --run --passWithNoTests /u);
    expect(testRun.split(" ")).toEqual(
      expect.arrayContaining([
        "scripts/lib/stepBudget.ts",
        "scripts/lib/stepBudget.test.ts",
        "scripts/pre-commit.test.ts",
      ]),
    );
  });

  it("a deleted file, even an asset, runs every test", async () => {
    const repo = createRepo('echo "$*" >> "$LOG"', { "public/logo.svg": "<svg/>\n" });
    rmSync(path.join(repo.root, "public/logo.svg"));

    const result = await repo.run();

    expect(result).toMatchObject({ status: 0, stderr: "" });
    expect(repo.logged()).toContain("--silent exec vp test run");
  });

  it("missing landing page dependencies are installed before any step runs", async () => {
    const repo = createRepo('echo "$*" >> "$LOG"');
    mkdirSync(path.join(repo.root, "site"));
    repo.write("site/package.json", "{}\n");

    const first = await repo.run();

    expect(first).toMatchObject({ status: 0, stderr: "" });
    expect(first.stdout).toContain(
      `check:changed: site/node_modules is missing; running pnpm ${LANDING_INSTALL}\n`,
    );
    expect(itemAt(repo.logged(), 0)).toBe(LANDING_INSTALL);
    expect(repo.logged().slice(1).toSorted()).toEqual([
      "--silent exec fallow dead-code",
      "--silent exec pnpm -C site build",
      "--silent exec vp fmt --check site/package.json",
      expect.stringMatching(/^--silent exec vp test related .* site\/package\.json$/u),
    ]);

    mkdirSync(path.join(repo.root, "site/node_modules/astro"), { recursive: true });
    repo.write("site/node_modules/astro/package.json", "{}\n");
    repo.write("site/package.json", '{"private":true}\n');

    const second = await repo.run();

    expect(second.status).toBe(0);
    expect(second.stdout).not.toContain("site/node_modules is missing");
    expect(repo.logged().filter((line) => line === LANDING_INSTALL)).toHaveLength(1);
  });

  it("a documentation-only change is formatted without installing the landing page dependencies", async () => {
    const repo = createRepo('echo "$*" >> "$LOG"');
    mkdirSync(path.join(repo.root, "site"));
    repo.write("site/package.json", "{}\n");
    repo.write(".git/info/exclude", "site/\n");
    repo.write("NOTES.md", "one\n");

    const result = await repo.run();

    expect(result).toMatchObject({ status: 0, stderr: "" });
    expect(result.stdout).not.toContain("site/node_modules is missing");
    expect(repo.logged()).toEqual(["--silent exec vp fmt --check NOTES.md"]);
  });

  it("a failed install stops the run before any step and says how to continue", async () => {
    const repo = createRepo(`echo "$*" >> "$LOG"; [ "$1" = -C ] && exit 7; exit 0`);
    mkdirSync(path.join(repo.root, "site"));
    repo.write("site/package.json", "{}\n");

    const result = await repo.run();

    expect(result.status).toBe(1);
    expect(result.stderr).toBe(
      `check:changed: pnpm ${LANDING_INSTALL} failed. Fix the install, then run check:changed again.\n`,
    );
    expect(repo.logged()).toEqual([LANDING_INSTALL]);
    expect(existsSync(repo.lock)).toBe(false);
  });

  it("a run that installed the landing page dependencies is cached", async () => {
    const repo = createRepo(
      `echo "$*" >> "$LOG"; [ "$3" = install ] && mkdir -p site/node_modules/astro && echo '{}' > site/node_modules/astro/package.json && echo 'layoutVersion: 5' > site/node_modules/.modules.yaml; exit 0`,
    );

    mkdirSync(path.join(repo.root, "site"));
    repo.write("site/package.json", "{}\n");

    const first = await repo.run();

    expect(first).toMatchObject({ status: 0, stderr: "" });
    expect(first.stdout).not.toContain("not cached");
    expect(repo.logged()).toContain(LANDING_INSTALL);

    const second = await repo.run();

    expect(second.stdout).toContain("Nothing changed since the last passing run.");
    expect(repo.logged().filter((line) => line === LANDING_INSTALL)).toHaveLength(1);
  });

  it("a file deleted while the landing page dependencies install still runs every test", async () => {
    const repo = createRepo(
      `echo "$*" >> "$LOG"; [ "$3" = install ] && rm public/logo.svg; exit 0`,
      { "public/logo.svg": "<svg/>\n", "site/package.json": "{}\n" },
    );

    repo.write("public/logo.svg", "<svg></svg>\n");

    expect(await repo.run()).toMatchObject({ status: 0, stderr: "" });
    expect(itemAt(repo.logged(), 0)).toBe(LANDING_INSTALL);
    expect(repo.logged()).toContain("--silent exec vp test run");
  });

  it("a change reverted while the landing page dependencies install leaves nothing to check", async () => {
    const repo = createRepo(`echo "$*" >> "$LOG"; [ "$3" = install ] && rm logo.svg; exit 0`, {
      "site/package.json": "{}\n",
    });

    repo.write("logo.svg", "<svg/>\n");

    const result = await repo.run();

    expect(result).toMatchObject({ status: 0, stderr: "" });
    expect(result.stdout).toMatch(/check:changed: no changes since [0-9a-f]{12}\.\n$/u);
    expect(repo.logged()).toEqual([LANDING_INSTALL]);
    expect(repo.cached()).toBe(false);
  });

  it("a ref with no merge base says how to continue", async () => {
    expect(await createRepo("exit 0").run(["nope"])).toEqual({
      status: 1,
      stdout: "",
      stderr:
        "check:changed: no merge base with nope. Run `git fetch origin`, or pass a ref: pnpm check:changed <ref>.\n",
    });
  });

  it.each([
    ["CHECK_CHANGED_CONCURRENCY", "1.5"],
    ["CHECK_CHANGED_TIMEOUT", "1e20"],
  ])("an invalid %s of %s exits 1 before any step and names the variable", async (name, value) => {
    const repo = createRepo('echo ran >> "$LOG"');
    repo.write("NOTES.md", "one\n");

    const result = await repo.run(["HEAD"], { [name]: value });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(name);
    expect(repo.logged()).toEqual([]);
  });
});

/** These pass only if steps start within a real-time window: steps must overlap within 0.2 s, and a step must print before a 0.5 s timeout. So they run alone, not beside other runs of the script. */
describe("check:changed, timed runs", () => {
  it("a failed step exits 1, shows its output, lets the others finish within CHECK_CHANGED_CONCURRENCY and is cached", async () => {
    const repo = createRepo(
      `echo start >> "$LOG"; sleep 0.2; echo end >> "$LOG"
case "$3 $4 $5" in "effect-tsgo vp lint") printf 'one\\ntwo' >&2; exit 3 ;; esac`,
    );

    repo.write("example.ts", "export const value = 1;\n");

    const result = await repo.run();

    expect(result.status).toBe(1);
    expect(result.stdout).toMatch(/^\[lint and typecheck .*\] one$/mu);
    expect(result.stdout).toMatch(/^\[lint and typecheck .*\] two$/mu);

    const summary = result.stdout.slice(result.stdout.indexOf("check:changed summary"));

    expect(summary.match(/^ {2}(?:pass|FAIL|TIMEOUT) {2}\w+/gmu)).toEqual([
      "  pass  format",
      "  FAIL  lint",
      "  pass  test",
      "  pass  typecheck",
      "  pass  fallow",
    ]);
    expect(repo.cached()).toBe(true);

    let running = 0;
    let peak = 0;

    for (const line of repo.logged()) {
      running += line === "start" ? 1 : -1;
      peak = Math.max(peak, running);
    }

    expect(repo.logged()).toHaveLength(10);
    expect(peak).toBe(2);
  });

  it("a step that runs too long is killed with everything it started, and the run is not cached", async () => {
    const repo = createRepo(`printf partial; ${HANGING_STEP}`);
    repo.write("NOTES.md", "one\n");

    const result = await repo.run(["HEAD"], { CHECK_CHANGED_TIMEOUT: "0.5" });

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("[format (1 files)] partial\n");
    expect(result.stdout).toContain("> format (1 files)  TIMEOUT  killed after 0.5s");
    expect(result.stdout).toContain("Raise CHECK_CHANGED_TIMEOUT");
    expect(result.stdout).toContain("  failure not cached: a step timed out\n");
    expect(repo.cached()).toBe(false);
    expect(repo.logged().filter(groupIsRunning)).toEqual([]);
  });
});

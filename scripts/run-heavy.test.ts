// @vitest-environment node
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vite-plus/test";

const SCRIPT = path.resolve(import.meta.dirname, "run-heavy.ts");
const WAIT = { timeout: 20_000, interval: 50 };

/** Each test gets its own temporary directory, and so its own lock, so no test meets a real run or another test. */
const FIXTURES = mkdtempSync(path.join(tmpdir(), "run-heavy-"));

afterAll(() => {
  rmSync(FIXTURES, { recursive: true });
});

/** Makes a temporary directory for one run, and so its own lock, optionally held by `holder`. */
function createCase(holder?: string) {
  const temp = mkdtempSync(path.join(FIXTURES, "case-"));
  const lock = path.join(temp, "huia-check-changed.lock");

  if (holder !== undefined) {
    writeFileSync(lock, JSON.stringify({ pid: process.pid, label: holder }));
  }

  return { temp, lock };
}

/** Starts the script on `args` with the lock in `temp`, dropping the held-lock marker a `pnpm test` run passes down. */
function start(temp: string, args: readonly string[], overrides: NodeJS.ProcessEnv = {}) {
  const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: temp, ...overrides };

  if (!("HUIA_MACHINE_LOCK_HELD" in overrides)) delete env.HUIA_MACHINE_LOCK_HELD;

  const child = spawn(process.execPath, [SCRIPT, ...args], { env, stdio: "pipe" });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => (stdout += chunk));
  child.stderr.on("data", (chunk: string) => (stderr += chunk));

  const exited = new Promise<number | null>((resolve) => {
    child.on("close", (code) => resolve(code));
  });

  return { child, exited, stdout: () => stdout, stderr: () => stderr };
}

/** A Node command that prints what the wrapped command sees: whether the lock file exists, its niceness and the held-lock marker. */
function reportCommand(lock: string, exitCode: number): string[] {
  return [
    process.execPath,
    "-e",
    `const { existsSync } = require("node:fs");
const { getPriority } = require("node:os");
console.log(JSON.stringify({ locked: existsSync(${JSON.stringify(lock)}), niceness: getPriority(), held: process.env.HUIA_MACHINE_LOCK_HELD }));
process.exit(${exitCode});`,
  ];
}

describe("scripts/run-heavy", () => {
  it("runs the command under the lock at lower priority, exits with its code and frees the lock", async () => {
    const { temp, lock } = createCase();
    const run = start(temp, reportCommand(lock, 3));

    expect(await run.exited).toBe(3);
    expect(JSON.parse(run.stdout())).toEqual({
      locked: true,
      niceness: expect.toSatisfy((value: number) => value >= 10),
      held: "1",
    });
    expect(existsSync(lock)).toBe(false);
  });

  it("waits for a live holder of the lock, then runs the command", async () => {
    const { temp, lock } = createCase("check:changed in /other");
    const run = start(temp, reportCommand(lock, 0));
    await vi.waitFor(() => expect(run.stderr()).toContain("run-heavy: waiting for"), WAIT);

    expect(run.stderr()).toBe(
      `run-heavy: waiting for check:changed in /other (pid ${process.pid}); two at once exhaust memory.\n`,
    );
    expect(run.stdout()).toBe("");

    rmSync(lock);

    expect(await run.exited).toBe(0);
    expect(JSON.parse(run.stdout())).toMatchObject({ locked: true });
    expect(existsSync(lock)).toBe(false);
  });

  it("runs at once when its parent already holds the lock, as waiting for the parent would deadlock", async () => {
    const { temp, lock } = createCase("check:changed in /here");
    const run = start(temp, reportCommand(lock, 0), { HUIA_MACHINE_LOCK_HELD: "1" });

    expect(await run.exited).toBe(0);
    expect(run.stderr()).toBe("");
    expect(JSON.parse(run.stdout())).toMatchObject({ locked: true, held: "1" });
  });

  it("SIGINT while waiting exits 130 without running the command or touching the holder's lock", async () => {
    const { temp, lock } = createCase("check:changed in /other");
    const run = start(temp, reportCommand(lock, 0));
    await vi.waitFor(() => expect(run.stderr()).toContain("run-heavy: waiting for"), WAIT);
    run.child.kill("SIGINT");

    expect(await run.exited).toBe(130);
    expect(run.stdout()).toBe("");
    expect(existsSync(lock)).toBe(true);
  });

  it("exits 2 with usage when no command is given", async () => {
    const run = start(createCase().temp, []);

    expect(await run.exited).toBe(2);
    expect(run.stderr()).toBe("Usage: node scripts/run-heavy.ts <command> [args...]\n");
  });
});

/// <reference types="node" />
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir, totalmem } from "node:os";
import path from "node:path";
import { Result as EffectResult } from "effect";
import { acquireMachineLock } from "./lib/machineLock.ts";
import { defaultConcurrency, positiveIntegerFromEnv, runLimited } from "./lib/stepBudget.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const REF = process.argv[2] ?? "origin/main";
const CODE = /\.[cm]?[jt]sx?$/u;
const FORMATTABLE = /\.[cm]?[jt]sx?$|\.jsonc?$|\.css$|\.md$|\.html$|\.ya?ml$/u;
const DOCS = /(?:^|\/)(?:docs|\.agents)\/|\.md$/u;

const CONTEXT =
  /^(?:AGENTS\.md|CLAUDE\.md|GLOSSARY\.md)$|^\.agents\/skills\/[^/]+\/SKILL\.md$|^tools\/agent-context\//u;

const CONFIG =
  /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|vite\.config\.ts|vitest\.config\.ts|tsconfig\.json|convex\/tsconfig\.json|shared\/tsconfig\.json|tools\/oxlint\/tsconfig\.anti-slop\.json|\.fallowrc\.json|doctor\.config\.jsonc)$/u;

const FORMAT_IGNORED =
  /^\.agents\/|^\.claude\/|^tools\/oxlint\/anti-slop\/|_generated\/|^src\/routeTree\.gen\.ts$|^site\/pnpm-lock\.yaml$/u;

const ANTI_SLOP_TSCONFIG = "tools/oxlint/tsconfig.anti-slop.json";
const CACHE = path.join(ROOT, "node_modules/.cache/check-changed.json");
const LOCK = path.join(tmpdir(), "huia-check-changed.lock");
const MAX_BUFFER = 256 * 1024 * 1024;
const REPO_FILES_PATHSPEC = ["--", ".", ":(exclude).repos"] as const;

type Step = { name: string; args: ReadonlyArray<string> };

type Outcome = "pass" | "FAIL" | "TIMEOUT";

type Result = { name: string; outcome: Outcome; time: string };

const runningGroups = new Set<number>();

function killGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    runningGroups.delete(pid);
  }
}

process.on("exit", () => {
  for (const pid of runningGroups) killGroup(pid);
});

for (const [signal, code] of [
  ["SIGINT", 130],
  ["SIGTERM", 143],
  ["SIGHUP", 129],
] as const) {
  process.on(signal, () => process.exit(code));
}

type CacheEntry = { key: string; summary: ReadonlyArray<string> };

function git(...args: ReadonlyArray<string>): string[] {
  return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: MAX_BUFFER,
  })
    .split("\n")
    .filter((line) => line !== "");
}

function isCacheEntry(value: unknown): value is CacheEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    "key" in value &&
    typeof value.key === "string" &&
    "summary" in value &&
    Array.isArray(value.summary)
  );
}

function readCache(): CacheEntry | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(CACHE, "utf8"));

    return isCacheEntry(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

type ReactDoctorScope = "changed" | "files";

function resolveReactDoctorScope(base: string): ReactDoctorScope {
  const trackedReposChanged =
    spawnSync("git", ["diff", "--quiet", base, "--", ".repos"], { cwd: ROOT }).status !== 0;

  if (trackedReposChanged) return "files";

  const untrackedReposChanged =
    git("ls-files", "--others", "--exclude-standard", "--", ".repos").length > 0;

  return untrackedReposChanged ? "files" : "changed";
}

function inputKey(
  base: string,
  files: ReadonlyArray<string>,
  reactDoctorScope: ReactDoctorScope,
): string {
  const diff = execFileSync(
    "git",
    [
      "diff",
      "--binary",
      "--no-renames",
      "--no-ext-diff",
      "--no-textconv",
      base,
      ...REPO_FILES_PATHSPEC,
    ],
    { cwd: ROOT, maxBuffer: MAX_BUFFER },
  );

  const hash = createHash("sha256")
    .update(`${base}\0${process.version}\0${reactDoctorScope}\0`)
    .update(diff);

  for (const file of files) {
    hash.update(`\0${file}\0`);
    const absolute = path.join(ROOT, file);

    if (statSync(absolute, { throwIfNoEntry: false })?.isFile())
      hash.update(readFileSync(absolute));
  }

  return hash.digest("hex");
}

function writeCache(key: string, summary: ReadonlyArray<string>): void {
  const temp = `${CACHE}.${process.pid}`;

  try {
    mkdirSync(path.dirname(CACHE), { recursive: true });
    writeFileSync(temp, JSON.stringify({ key, summary }));
    renameSync(temp, CACHE);
  } catch (error) {
    console.warn(`  pass not cached: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function runStep(step: Step, timeoutSeconds: number): Promise<Result> {
  return new Promise((resolve) => {
    const started = performance.now();
    let pending = "";
    let settled = false;
    let timedOut = false;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      if (child.pid !== undefined) runningGroups.delete(child.pid);

      if (pending !== "") console.log(`[${step.name}] ${pending}`);
      let outcome: Outcome = ok ? "pass" : "FAIL";

      if (timedOut) outcome = "TIMEOUT";

      const time = timedOut
        ? `killed after ${timeoutSeconds}s`
        : `${((performance.now() - started) / 1000).toFixed(1)}s`;

      console.log(`> ${step.name}  ${outcome}  ${time}`);
      resolve({ name: step.name, outcome, time });
    };

    const write = (chunk: Buffer) => {
      pending += chunk.toString();
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";

      for (const line of lines) console.log(`[${step.name}] ${line}`);
    };

    const child = spawn("pnpm", ["--silent", "exec", ...step.args], { cwd: ROOT, detached: true });

    if (child.pid !== undefined) runningGroups.add(child.pid);

    const timer = setTimeout(() => {
      timedOut = true;

      if (child.pid !== undefined) killGroup(child.pid);
    }, timeoutSeconds * 1000);

    child.stdout.on("data", write);
    child.stderr.on("data", write);
    child.on("error", (error) => {
      console.log(`[${step.name}] ${error.message}`);
      finish(false);
    });
    child.on("close", (code) => finish(code === 0));
  });
}

async function main(): Promise<void> {
  const mergeBase = spawnSync("git", ["merge-base", "HEAD", REF], { cwd: ROOT, encoding: "utf8" });

  if (mergeBase.status !== 0) {
    console.error(
      `check:changed: no merge base with ${REF}. Run \`git fetch origin\`, or pass a ref: pnpm check:changed <ref>.`,
    );
    process.exit(1);
  }

  const base = mergeBase.stdout.trim();
  const shortBase = base.slice(0, 12);
  const untracked = git("ls-files", "--others", "--exclude-standard", ...REPO_FILES_PATHSPEC);
  const changed = git("diff", "--name-only", "--no-renames", base, ...REPO_FILES_PATHSPEC);
  const files = [...new Set([...changed, ...untracked])].toSorted();

  if (files.length === 0) {
    console.log(`check:changed: no changes since ${shortBase}.`);
    process.exit(0);
  }

  const reactDoctorScope = resolveReactDoctorScope(base);
  const cache = readCache();
  const key = inputKey(base, files, reactDoctorScope);

  if (cache?.key === key) {
    console.log("Nothing changed since the last passing run.\n");
    console.log(cache.summary.join("\n"));
    process.exit(0);
  }

  const timeoutSeconds = EffectResult.getOrThrow(
    positiveIntegerFromEnv("CHECK_CHANGED_TIMEOUT", 900),
  );

  console.log(`check:changed: ${files.length} files since ${shortBase}`);

  const present = files.filter((file) => existsSync(path.join(ROOT, file)));
  const formatted = present.filter((file) => FORMATTABLE.test(file) && !FORMAT_IGNORED.test(file));
  const codeChanged = files.some((file) => CODE.test(file));
  const configChanged = files.some((file) => CONFIG.test(file));
  const contextChanged = files.some((file) => CONTEXT.test(file));
  const docsOnly = files.every((file) => DOCS.test(file));
  const statuses = git("diff", "--name-status", "--no-renames", base, ...REPO_FILES_PATHSPEC);

  const addedOrDeleted =
    untracked.length > 0 ||
    statuses.some((line) => line.startsWith("A\t") || line.startsWith("D\t"));

  const steps: Step[] = [];
  const skipped: string[] = [];

  if (configChanged) {
    steps.push({
      name: "format (all files; config changed)",
      args: ["vp", "fmt", "--check", ".", "!**/_generated/**", "!**/routeTree.gen.ts"],
    });
  } else if (formatted.length > 0) {
    steps.push({
      name: `format (${formatted.length} files)`,
      args: ["vp", "fmt", "--check", ...formatted],
    });
  }

  const reactDoctorFilesPath = path.join(tmpdir(), `huia-react-doctor-files-${process.pid}.txt`);

  if (docsOnly) {
    skipped.push("lint, typecheck and fallow: documentation only");
  } else {
    if (codeChanged || configChanged) {
      steps.push(
        {
          name: "lint and typecheck (all files; a type change can break any file)",
          args: [
            "vp",
            "lint",
            "--deny-warnings",
            "--report-unused-disable-directives-severity=error",
          ],
        },
        {
          name: "test (all files; a subset is not faster at this size)",
          args: ["vp", "test", "run"],
        },
        { name: "typecheck:anti-slop", args: ["tsc", "-p", ANTI_SLOP_TSCONFIG, "--noEmit"] },
      );

      if (reactDoctorScope === "changed") {
        steps.push({
          name: "react doctor (new issues since the base)",
          args: [
            "react-doctor",
            "--scope",
            "changed",
            "--base",
            base,
            "--include-untracked",
            "--blocking",
            "warning",
            "--no-score",
          ],
        });
      } else if (present.length > 0) {
        writeFileSync(reactDoctorFilesPath, `${present.join("\n")}\n`);
        steps.push({
          name: "react doctor (changed files, excluding .repos)",
          args: [
            "react-doctor",
            "--scope",
            "files",
            "--changed-files-from",
            reactDoctorFilesPath,
            "--blocking",
            "warning",
            "--no-score",
          ],
        });
      }
    } else {
      skipped.push("lint and typecheck: no code or config changed");
    }

    if (addedOrDeleted || configChanged) {
      steps.push({ name: "fallow dead-code", args: ["fallow", "dead-code"] });
    } else {
      skipped.push("fallow: no file added or deleted");
    }
  }

  if (contextChanged && !codeChanged && !configChanged) {
    steps.push({
      name: "test (agent context budget)",
      args: ["vp", "test", "run", "tools/agent-context/agent-context.test.ts"],
    });
  }

  if (!codeChanged && !configChanged && !contextChanged) {
    skipped.push("tests: no code, config or measured agent docs changed");
  }

  const landingChanged = files.some(
    (file) =>
      file.startsWith("site/") ||
      file === "src/styles.css" ||
      file === "src/font-fallbacks.css" ||
      file.startsWith("src/assets/fonts/"),
  );

  if (landingChanged) {
    steps.push({
      name: "landing page",
      args: ["pnpm", "-C", "site", "build"],
    });
  }

  EffectResult.getOrThrow(
    await acquireMachineLock(LOCK, ROOT, (holder) => {
      console.log(
        `check:changed: waiting for the run in ${holder.label} (pid ${holder.pid}); two at once exhaust memory.`,
      );
    }),
  );

  const concurrency = EffectResult.getOrThrow(
    positiveIntegerFromEnv(
      "CHECK_CHANGED_CONCURRENCY",
      defaultConcurrency(
        availableParallelism(),
        process.platform === "darwin" ? totalmem() : process.availableMemory(),
      ),
    ),
  );

  console.log(`check:changed: up to ${concurrency} steps at once`);
  let results: Result[];

  try {
    results = await runLimited(steps, concurrency, (step) => runStep(step, timeoutSeconds));
  } finally {
    rmSync(reactDoctorFilesPath, { force: true });
  }

  const summary = ["check:changed summary"];

  for (const result of results) {
    summary.push(`  ${result.outcome}  ${result.name}  ${result.time}`);
  }

  if (results.some((result) => result.outcome === "TIMEOUT")) {
    summary.push(
      "  TIMEOUT means the step was killed, not that it failed. Raise CHECK_CHANGED_TIMEOUT or lower CHECK_CHANGED_CONCURRENCY.",
    );
  }

  if (
    results.some((result) => result.outcome !== "pass") &&
    !existsSync(path.join(ROOT, "site", "node_modules", "astro", "package.json"))
  ) {
    summary.push(
      "  Install the landing page dependencies with pnpm -C site install --frozen-lockfile.",
    );
  }

  for (const note of skipped) summary.push(`  skipped  ${note}`);

  console.log(`\n${summary.join("\n")}`);

  if (results.some((result) => result.outcome !== "pass")) {
    process.exitCode = 1;
  } else if (inputKey(base, files, resolveReactDoctorScope(base)) === key) {
    writeCache(key, summary);
  } else {
    console.log("  pass not cached: files changed during the run");
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

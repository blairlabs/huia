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
import { Data, Effect, Result } from "effect";
import { readCache } from "./lib/checkCache.ts";
import { checkConvexGeneratedModules } from "./lib/convexGeneratedModules.ts";
import { errnoCode } from "./lib/errno.ts";
import { acquireMachineLock } from "./lib/machineLock.ts";
import { runScriptEffect } from "./lib/runScriptEffect.ts";
import { defaultConcurrency, positiveIntegerFromEnv, runLimited } from "./lib/stepBudget.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const REF = process.argv[2] ?? "origin/main";
const CODE = /\.[cm]?[jt]sx?$/u;
const FORMATTABLE = /\.[cm]?[jt]sx?$|\.jsonc?$|\.css$|\.md$|\.html$|\.ya?ml$/u;
const DOCS = /(?:^|\/)(?:docs|\.agents)\/|\.md$/u;

const CONFIG =
  /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|vite\.config\.ts|vitest\.config\.ts|tsconfig\.json|convex\/tsconfig\.json|shared\/tsconfig\.json|tools\/oxlint\/tsconfig\.anti-slop\.json|\.fallowrc\.json|doctor\.config\.jsonc)$/u;

const FORMAT_IGNORED =
  /^\.agents\/|^tools\/oxlint\/anti-slop\/|_generated\/|^src\/routeTree\.gen\.ts$|^site\/pnpm-lock\.yaml$/u;

const ANTI_SLOP_TSCONFIG = "tools/oxlint/tsconfig.anti-slop.json";
const CACHE = path.join(ROOT, "node_modules/.cache/check-changed.json");
const LOCK = path.join(tmpdir(), "huia-check-changed.lock");
const MAX_BUFFER = 256 * 1024 * 1024;
const REPO_FILES_PATHSPEC = ["--", ".", ":(exclude).repos"] as const;

type Step = { name: string; args: ReadonlyArray<string> };

type Outcome = "pass" | "FAIL" | "TIMEOUT";

type StepResult = { name: string; outcome: Outcome; time: string };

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

class CheckInputError extends Data.TaggedError("CheckInputError")<{
  readonly operation: "git" | "inputKey";
  readonly reason: "GitFailed" | "FileReadFailed";
  readonly detail: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

function gitFailure(args: ReadonlyArray<string>, cause: unknown): CheckInputError {
  return new CheckInputError({
    operation: "git",
    reason: "GitFailed",
    detail: `git ${args.join(" ")}`,
    message: `git ${args.join(" ")} failed (${errnoCode(cause) ?? "non-zero exit"}). Run check:changed inside the repository with git installed.`,
    cause,
  });
}

/**
 * Run `git` with `args` in the repository root and return its non-empty output lines.
 *
 * @returns The output lines, or `CheckInputError` when git cannot run or exits non-zero.
 */
function git(...args: ReadonlyArray<string>): Result.Result<string[], CheckInputError> {
  try {
    return Result.succeed(
      execFileSync("git", ["-c", "core.quotePath=false", ...args], {
        cwd: ROOT,
        encoding: "utf8",
        maxBuffer: MAX_BUFFER,
      })
        .split("\n")
        .filter((line) => line !== ""),
    );
  } catch (cause) {
    return Result.fail(gitFailure(args, cause));
  }
}

type ReactDoctorScope = "changed" | "files";

/**
 * Choose whether react doctor can diff against the base or must scan the changed files, which happens when `.repos` differs from the base.
 *
 * @returns The scope, or `CheckInputError` when listing untracked `.repos` files fails.
 */
function resolveReactDoctorScope(base: string): Result.Result<ReactDoctorScope, CheckInputError> {
  const trackedReposChanged =
    spawnSync("git", ["diff", "--quiet", base, "--", ".repos"], { cwd: ROOT }).status !== 0;

  if (trackedReposChanged) return Result.succeed("files");

  const untracked = git("ls-files", "--others", "--exclude-standard", "--", ".repos");

  if (Result.isFailure(untracked)) return Result.fail(untracked.failure);

  return Result.succeed(untracked.success.length > 0 ? "files" : "changed");
}

/**
 * Hash the diff against `base` and the content of every changed file into the cache key.
 *
 * @returns The hex digest, or `CheckInputError` when the diff cannot be produced or a changed file cannot be read.
 */
function inputKey(
  base: string,
  files: ReadonlyArray<string>,
  reactDoctorScope: ReactDoctorScope,
): Result.Result<string, CheckInputError> {
  const diffArgs = [
    "diff",
    "--binary",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    base,
    ...REPO_FILES_PATHSPEC,
  ];

  let diff: Buffer;

  try {
    diff = execFileSync("git", diffArgs, { cwd: ROOT, maxBuffer: MAX_BUFFER });
  } catch (cause) {
    return Result.fail(gitFailure(diffArgs, cause));
  }

  const hash = createHash("sha256")
    .update(`${base}\0${process.version}\0${reactDoctorScope}\0`)
    .update(diff);

  for (const file of files) {
    hash.update(`\0${file}\0`);
    const absolute = path.join(ROOT, file);

    try {
      if (statSync(absolute, { throwIfNoEntry: false })?.isFile())
        hash.update(readFileSync(absolute));
    } catch (cause) {
      return Result.fail(
        new CheckInputError({
          operation: "inputKey",
          reason: "FileReadFailed",
          detail: file,
          message: `${file} could not be read to key the check cache (${errnoCode(cause) ?? "unknown error"}). Fix its permissions and retry.`,
          cause,
        }),
      );
    }
  }

  return Result.succeed(hash.digest("hex"));
}

function writeCache(key: string, summary: ReadonlyArray<string>): void {
  const temp = `${CACHE}.${process.pid}`;

  try {
    mkdirSync(path.dirname(CACHE), { recursive: true });
    writeFileSync(temp, JSON.stringify({ key, summary }));
    renameSync(temp, CACHE);
  } catch (cause) {
    console.warn(`  pass not cached: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

function runStep(step: Step, timeoutSeconds: number): Promise<StepResult> {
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

function reportFailure(error: { readonly message: string }): number {
  console.error(`check:changed: ${error.message}`);

  return 1;
}

async function main(): Promise<number> {
  const mergeBase = spawnSync("git", ["merge-base", "HEAD", REF], { cwd: ROOT, encoding: "utf8" });

  if (mergeBase.status !== 0) {
    console.error(
      `check:changed: no merge base with ${REF}. Run \`git fetch origin\`, or pass a ref: pnpm check:changed <ref>.`,
    );

    return 1;
  }

  const base = mergeBase.stdout.trim();
  const shortBase = base.slice(0, 12);

  const listed = Result.all({
    untracked: git("ls-files", "--others", "--exclude-standard", ...REPO_FILES_PATHSPEC),
    changed: git("diff", "--name-only", "--no-renames", base, ...REPO_FILES_PATHSPEC),
    statuses: git("diff", "--name-status", "--no-renames", base, ...REPO_FILES_PATHSPEC),
  });

  if (Result.isFailure(listed)) return reportFailure(listed.failure);
  const { untracked, changed, statuses } = listed.success;
  const files = [...new Set([...changed, ...untracked])].toSorted();

  if (files.length === 0) {
    console.log(`check:changed: no changes since ${shortBase}.`);

    return 0;
  }

  const reactDoctorScope = resolveReactDoctorScope(base);

  if (Result.isFailure(reactDoctorScope)) return reportFailure(reactDoctorScope.failure);
  const cache = await runScriptEffect(readCache(CACHE));

  if (Result.isFailure(cache)) console.warn(`check:changed: ${cache.failure.message}`);
  const key = inputKey(base, files, reactDoctorScope.success);

  if (Result.isFailure(key)) return reportFailure(key.failure);

  if (Result.isSuccess(cache) && cache.success?.key === key.success) {
    console.log("Nothing changed since the last passing run.\n");
    console.log(cache.success.summary.join("\n"));

    return 0;
  }

  const convexFileAddedOrDeleted =
    untracked.some((file) => file.startsWith("convex/")) ||
    statuses.some((line) => /^[AD]\tconvex\//u.test(line));

  if (convexFileAddedOrDeleted) {
    const generated = await runScriptEffect(checkConvexGeneratedModules(ROOT));

    if (Result.isFailure(generated)) return reportFailure(generated.failure);
  }

  const timeout = positiveIntegerFromEnv("CHECK_CHANGED_TIMEOUT", 900);

  if (Result.isFailure(timeout)) return reportFailure(timeout.failure);
  const timeoutSeconds = timeout.success;
  console.log(`check:changed: ${files.length} files since ${shortBase}`);

  const present = files.filter((file) => existsSync(path.join(ROOT, file)));
  const formatted = present.filter((file) => FORMATTABLE.test(file) && !FORMAT_IGNORED.test(file));
  const codeChanged = files.some((file) => CODE.test(file));
  const configChanged = files.some((file) => CONFIG.test(file));
  const docsOnly = files.every((file) => DOCS.test(file));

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

      if (reactDoctorScope.success === "changed") {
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

  if (!codeChanged && !configChanged) {
    skipped.push("tests: no code or config changed");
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

  const exitCode = await runScriptEffect(
    acquireMachineLock(LOCK, ROOT, (holder) => {
      console.log(
        `check:changed: waiting for the run in ${holder.label} (pid ${holder.pid}); two at once exhaust memory.`,
      );
    }).pipe(
      Effect.andThen(
        Effect.promise(() =>
          runPlannedSteps({
            base,
            files,
            key: key.success,
            steps,
            skipped,
            timeoutSeconds,
            reactDoctorFilesPath,
          }),
        ),
      ),
      Effect.scoped,
    ),
  );

  if (Result.isFailure(exitCode)) return reportFailure(exitCode.failure);

  return exitCode.success;
}

type CheckPlan = {
  base: string;
  files: ReadonlyArray<string>;
  key: string;
  steps: ReadonlyArray<Step>;
  skipped: ReadonlyArray<string>;
  timeoutSeconds: number;
  reactDoctorFilesPath: string;
};

/** Run the planned steps, print their summary and cache a pass. The caller holds the machine lock until this returns the exit code. */
async function runPlannedSteps({
  base,
  files,
  key,
  steps,
  skipped,
  timeoutSeconds,
  reactDoctorFilesPath,
}: CheckPlan): Promise<number> {
  const budget = positiveIntegerFromEnv(
    "CHECK_CHANGED_CONCURRENCY",
    defaultConcurrency(
      availableParallelism(),
      process.platform === "darwin" ? totalmem() : process.availableMemory(),
    ),
  );

  if (Result.isFailure(budget)) return reportFailure(budget.failure);
  const concurrency = budget.success;

  console.log(`check:changed: up to ${concurrency} steps at once`);
  let results: StepResult[];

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

  if (results.some((result) => result.outcome !== "pass")) return 1;
  const finalScope = resolveReactDoctorScope(base);

  const finalKey = Result.isSuccess(finalScope)
    ? inputKey(base, files, finalScope.success)
    : finalScope;

  if (Result.isSuccess(finalKey) && finalKey.success === key) {
    writeCache(key, summary);
  } else {
    const reason = Result.isFailure(finalKey)
      ? finalKey.failure.message
      : "files changed during the run";

    console.log(`  pass not cached: ${reason}`);
  }

  return 0;
}

try {
  process.exitCode = await main();
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : cause);
  process.exit(1);
}

/// <reference types="node" />
import { createHash } from "node:crypto";
import { availableParallelism, tmpdir, totalmem } from "node:os";
import path from "node:path";
import { Console, Data, Effect, FileSystem, Option, Predicate, Result, Stream } from "effect";
import type { PlatformError } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { readCache } from "./lib/checkCache.ts";
import type { CacheEntry } from "./lib/checkCache.ts";
import { CliExit, exitWith, runCommandLine, runScript } from "./lib/cli.ts";
import { checkConvexGeneratedModules } from "./lib/convexGeneratedModules.ts";
import { errnoCode, failWithErrno } from "./lib/errno.ts";
import { acquireMachineLock } from "./lib/machineLock.ts";
import { runCommand } from "./lib/runCommand.ts";
import {
  defaultConcurrency,
  positiveIntegerFromEnv,
  positiveNumberFromEnv,
} from "./lib/stepBudget.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const CODE = /\.[cm]?[jt]sx?$/u;
const FORMATTABLE = /\.[cm]?[jt]sx?$|\.jsonc?$|\.css$|\.md$|\.html$|\.ya?ml$/u;
const DOCS = /(?:^|\/)(?:docs|\.agents|\.claude\/skills)\/|\.md$/u;
const TEST_FILE = /\.test\.tsx?$/u;

/** Tests here start the scripts they cover as child processes, so no import connects a changed script, or a module it imports, to them. */
const SCRIPT_TESTS = /^(?:scripts|tools)\//u;
const EXTENSION = /\.[^./]+$/u;

const CONFIG =
  /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|vite\.config\.ts|vitest\.config\.ts|tsconfig\.json|convex\/tsconfig\.json|shared\/tsconfig\.json|tools\/oxlint\/tsconfig\.anti-slop\.json|\.fallowrc\.json|doctor\.config\.jsonc)$/u;

const FORMAT_IGNORED =
  /^\.agents\/|^\.claude\/skills\/|^tools\/oxlint\/anti-slop\/|_generated\/|^src\/routeTree\.gen\.ts$|^site\/pnpm-lock\.yaml$/u;

const ANTI_SLOP_TSCONFIG = "tools/oxlint/tsconfig.anti-slop.json";
const CACHE_DIR = "node_modules/.cache/check-changed";
const CACHE = path.join(ROOT, CACHE_DIR, "result.json");
const LAST_LOG = `${CACHE_DIR}/last.log`;

/** Files pnpm rewrites on install, hashed into the cache key so a run that failed for want of dependencies is not replayed after installing them. */
const INSTALL_STATE = ["node_modules/.modules.yaml", "site/node_modules/.modules.yaml"] as const;
const LOCK = path.join(tmpdir(), "huia-check-changed.lock");
const REPO_FILES_PATHSPEC = ["--", ".", ":(exclude).repos"] as const;

type Step = { name: string; args: ReadonlyArray<string> };

type Outcome = "pass" | "FAIL" | "TIMEOUT";

/** `output` holds every line the step printed, its result line last. */
type StepResult = { name: string; outcome: Outcome; time: string; output: ReadonlyArray<string> };

class CheckInputError extends Data.TaggedError("CheckInputError")<{
  readonly operation: "mergeBase" | "git" | "inputKey" | "writeReactDoctorFiles";
  readonly reason: "NoMergeBase" | "GitFailed" | "FileReadFailed" | "FileWriteFailed";
  readonly detail: string;
  readonly message: string;
  readonly cause?: unknown;
}> {}

function gitFailure(
  args: ReadonlyArray<string>,
  errorCode: string | undefined,
  cause?: unknown,
): CheckInputError {
  return new CheckInputError({
    operation: "git",
    reason: "GitFailed",
    detail: `git ${args.join(" ")}`,
    message: `git ${args.join(" ")} failed (${errorCode ?? "non-zero exit"}). Run check:changed inside the repository with git installed.`,
    cause,
  });
}

function exitedWithZero(status: ChildProcessSpawner.ExitStatus): boolean {
  return Predicate.isTagged(status, "Exited") && status.code === 0;
}

/**
 * Run `git` with `args` in the repository root, showing its errors on standard error.
 *
 * @returns The raw output, or `CheckInputError` when git cannot run or exits non-zero.
 */
const gitOutput = Effect.fn("gitOutput")(function* (args: ReadonlyArray<string>) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const [output, status] = yield* spawner
    .spawn(
      ChildProcess.make("git", ["-c", "core.quotePath=false", ...args], {
        cwd: ROOT,
        detached: false,
        stdin: "ignore",
        stderr: "inherit",
      }),
    )
    .pipe(
      Effect.flatMap((child) =>
        Effect.all([Stream.mkUint8Array(child.stdout), child.exitStatus], {
          concurrency: "unbounded",
        }),
      ),
      Effect.catchTag(
        "PlatformError",
        failWithErrno(({ errorCode, cause }) => gitFailure(args, errorCode, cause)),
      ),
    );

  if (!exitedWithZero(status)) return yield* gitFailure(args, undefined);

  return output;
}, Effect.scoped);

/**
 * Run `git` with `args` in the repository root.
 *
 * @returns Its non-empty output lines, or `CheckInputError` when git cannot run or exits non-zero.
 */
const gitLines = Effect.fn("gitLines")(function* (...args: ReadonlyArray<string>) {
  const output = yield* gitOutput(args);

  return new TextDecoder("utf-8", { ignoreBOM: true })
    .decode(output)
    .split("\n")
    .filter((line) => line !== "");
});

/**
 * Find the commit this branch shares with `ref`.
 *
 * @returns The commit, or `CheckInputError` when git finds none.
 */
const mergeBase = Effect.fn("mergeBase")(function* (ref: string) {
  const noMergeBase = (cause?: unknown) =>
    new CheckInputError({
      operation: "mergeBase",
      reason: "NoMergeBase",
      detail: ref,
      message: `no merge base with ${ref}. Run \`git fetch origin\`, or pass a ref: pnpm check:changed <ref>.`,
      cause,
    });

  const { code, stdout } = yield* runCommand("git", ["merge-base", "HEAD", ref], {
    cwd: ROOT,
  }).pipe(Effect.catchTag("CommandSpawnError", (error) => Effect.fail(noMergeBase(error))));

  if (code !== 0) return yield* noMergeBase();

  return stdout.trim();
});

type ReactDoctorScope = "changed" | "files";

/**
 * Choose whether react doctor can diff against the base or must scan the changed files, which happens when `.repos` differs from the base.
 *
 * @returns The scope, or `CheckInputError` when `.repos` cannot be compared with the base.
 */
const resolveReactDoctorScope = Effect.fn("resolveReactDoctorScope")(function* (base: string) {
  const tracked = yield* gitLines("diff", "--name-only", base, "--", ".repos");
  const untracked = yield* gitLines("ls-files", "--others", "--exclude-standard", "--", ".repos");
  const scope: ReactDoctorScope = tracked.length + untracked.length > 0 ? "files" : "changed";

  return scope;
});

/** Read `absolute`, or return `undefined` when nothing is there or it is not a regular file. */
const readRegularFile = Effect.fnUntraced(function* (absolute: string) {
  const fs = yield* FileSystem.FileSystem;

  const type = yield* fs.stat(absolute).pipe(
    Effect.map((info) => info.type),
    Effect.catchTag("PlatformError", (error) =>
      ["ENOENT", "ENOTDIR"].includes(errnoCode(error.reason.cause) ?? "")
        ? Effect.undefined
        : Effect.fail(error),
    ),
  );

  return type === "File" ? yield* fs.readFile(absolute) : undefined;
});

/**
 * Hash the diff against `base` and the content of every changed file into the cache key.
 *
 * @returns The hex digest, or `CheckInputError` when the diff cannot be produced or a changed file cannot be read.
 */
const inputKey = Effect.fn("inputKey")(function* (
  base: string,
  files: ReadonlyArray<string>,
  reactDoctorScope: ReactDoctorScope,
) {
  const diff = yield* gitOutput([
    "diff",
    "--binary",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    base,
    ...REPO_FILES_PATHSPEC,
  ]);

  const hash = createHash("sha256")
    .update(`${base}\0${process.version}\0${reactDoctorScope}\0`)
    .update(diff);

  for (const file of [...files, ...INSTALL_STATE]) {
    hash.update(`\0${file}\0`);

    const content = yield* readRegularFile(path.join(ROOT, file)).pipe(
      Effect.catchTag(
        "PlatformError",
        failWithErrno(
          ({ errorCode, cause }) =>
            new CheckInputError({
              operation: "inputKey",
              reason: "FileReadFailed",
              detail: file,
              message: `${file} could not be read to key the check cache (${errorCode ?? "unknown error"}). Fix its permissions and retry.`,
              cause,
            }),
        ),
      ),
    );

    if (content !== undefined) hash.update(content);
  }

  return hash.digest("hex");
});

function platformMessage({ reason }: PlatformError.PlatformError): string {
  return reason.cause instanceof Error ? reason.cause.message : reason.message;
}

/** Write `content` to `file` through a temporary file, so a reader never sees half of it. */
const writeFileAtomic = Effect.fnUntraced(function* (file: string, content: string) {
  const fs = yield* FileSystem.FileSystem;
  const temp = `${file}.${process.pid}`;

  yield* fs.writeFileString(temp, content);
  yield* fs.rename(temp, file);
});

/** Write the full output of a finished run to `LAST_LOG`, and record `entry` as the result to replay, or remove the last one when `entry` is `undefined`. Either failing is only a warning, because the checks still ran. */
const recordRun = Effect.fn("recordRun")(
  function* (log: ReadonlyArray<string>, entry: CacheEntry | undefined) {
    const fs = yield* FileSystem.FileSystem;

    yield* fs.makeDirectory(path.join(ROOT, CACHE_DIR), { recursive: true });
    yield* writeFileAtomic(path.join(ROOT, LAST_LOG), `${log.join("\n")}\n`);

    if (entry === undefined) yield* fs.remove(CACHE, { force: true });
    else yield* writeFileAtomic(CACHE, JSON.stringify(entry));

    yield* Console.log(`\nFull output: ${LAST_LOG}`);
  },
  Effect.catchTag("PlatformError", (error) =>
    Console.warn(`  run not recorded: ${platformMessage(error)}`),
  ),
);

/** Kill process group `pid` if this process exits before the current scope closes, as an uncaught exception does. The machine lock is released then, so a step left running would share memory with the next run. */
const killGroupAtExit = Effect.fnUntraced(function* (pid: number) {
  const onExit = () => void Result.try(() => process.kill(-pid, "SIGKILL"));

  yield* Effect.acquireRelease(
    Effect.sync(() => process.on("exit", onExit)),
    () => Effect.sync(() => process.off("exit", onExit)),
  );
});

/** Run `step` in its own process group, passing its output to `write`, and return whether it exited with code 0. Closing the scope kills the whole group. */
const runStepProcess = Effect.fnUntraced(function* (step: Step, write: (chunk: string) => void) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const child = yield* spawner.spawn(
    ChildProcess.make("pnpm", ["--silent", "exec", ...step.args], {
      cwd: ROOT,
      detached: true,
      killSignal: "SIGKILL",
    }),
  );

  yield* killGroupAtExit(child.pid);

  yield* Stream.merge(Stream.decodeText(child.stdout), Stream.decodeText(child.stderr)).pipe(
    Stream.runForEach((chunk) => Effect.sync(() => write(chunk))),
  );

  return exitedWithZero(yield* child.exitStatus);
}, Effect.scoped);

const runStep = Effect.fn("runStep")(function* (step: Step, timeoutSeconds: number) {
  const started = performance.now();
  const output: string[] = [];
  let pending = "";

  const print = (line: string) => {
    output.push(line);
    console.log(line);
  };

  const write = (chunk: string) => {
    const lines = `${pending}${chunk}`.split("\n");
    pending = lines.pop() ?? "";

    for (const line of lines) print(`[${step.name}] ${line}`);
  };

  const passed = yield* runStepProcess(step, write).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.as(
        Effect.sync(() => print(`[${step.name}] ${platformMessage(error)}`)),
        false,
      ),
    ),
    Effect.timeoutOption(timeoutSeconds * 1000),
  );

  if (pending !== "") print(`[${step.name}] ${pending}`);

  const outcome: Outcome = Option.match(passed, {
    onNone: () => "TIMEOUT",
    onSome: (ok) => (ok ? "pass" : "FAIL"),
  });

  const time = Option.isNone(passed)
    ? `killed after ${timeoutSeconds}s`
    : `${((performance.now() - started) / 1000).toFixed(1)}s`;

  print(`> ${step.name}  ${outcome}  ${time}`);

  const result: StepResult = { name: step.name, outcome, time, output };

  return result;
});

/**
 * Write the list of files react doctor reads, removing it when the scope closes.
 *
 * @returns Nothing once the list is written, or `CheckInputError` when it cannot be.
 */
const writeReactDoctorFiles = Effect.fn("writeReactDoctorFiles")(function* (
  file: string,
  files: ReadonlyArray<string>,
) {
  const fs = yield* FileSystem.FileSystem;

  yield* Effect.acquireRelease(fs.writeFileString(file, `${files.join("\n")}\n`), () =>
    Effect.ignore(fs.remove(file, { force: true })),
  ).pipe(
    Effect.catchTag(
      "PlatformError",
      failWithErrno(
        ({ errorCode, cause }) =>
          new CheckInputError({
            operation: "writeReactDoctorFiles",
            reason: "FileWriteFailed",
            detail: file,
            message: `${file} could not be written (${errorCode ?? "unknown error"}). Check free disk space and TMPDIR, then retry.`,
            cause,
          }),
      ),
    ),
  );
});

/**
 * Find the files in `pathspecs` that name a changed file: by its path for code and for a file without an extension, which a test reads as `convex/betterAuth/schema.ts` or `.githooks/pre-commit` and a script imports as `../../../convex/lib/stripeApiVersion.ts`, and by its file name otherwise, which a test reads relative to itself as `../../styles.css`. A file at the root without an extension, such as `LICENSE`, has no name distinctive enough to search for.
 *
 * @returns The files, none when `git grep` exits 1 because nothing matches, or `CheckInputError` when git cannot search them.
 */
const filesNaming = Effect.fn("filesNaming")(function* (
  files: ReadonlyArray<string>,
  pathspecs: ReadonlyArray<string>,
) {
  const names = files.flatMap((file) => {
    if (CODE.test(file)) return [file];

    if (EXTENSION.test(file)) return [path.posix.basename(file)];

    return file.includes("/") ? [file] : [];
  });

  if (names.length === 0) return [];

  const args = ["grep", "-l", "-F", ...names.flatMap((name) => ["-e", name]), "--", ...pathspecs];

  const { code, stdout } = yield* runCommand("git", args, { cwd: ROOT }).pipe(
    Effect.catchTag("CommandSpawnError", (error) =>
      Effect.fail(gitFailure(args, undefined, error)),
    ),
  );

  if (code === 1) return [];

  if (code !== 0) return yield* gitFailure(args, undefined);

  return stdout.split("\n").filter((line) => line !== "");
});

/**
 * Choose the test step. Every test runs when `runAll` is set: config can change any test, a deleted file can break a test no longer connected to it, and a new Convex module reaches tests through `import.meta.glob`. Otherwise only the tests that import a changed file run, with each changed file's sibling test, every test that names a changed file (they read it from disk, as `src/styles.test.ts` reads the stylesheet) and, when a script or a module a script names changed, every script test.
 *
 * @returns The step, none when no test is related to the change, or `CheckInputError` when git cannot list or search the tests.
 */
const planTests = Effect.fn("planTests")(function* ({
  present,
  runAll,
}: {
  present: ReadonlyArray<string>;
  runAll: boolean;
}) {
  const fs = yield* FileSystem.FileSystem;

  if (runAll) {
    const step: Step = {
      name: "test (all files; config changed, a file was deleted or a Convex module was added)",
      args: ["vp", "test", "run"],
    };

    return step;
  }

  const code = present.filter((file) => CODE.test(file));

  const withExtension = present.filter((file) => EXTENSION.test(file));

  const siblings = yield* Effect.filter(
    withExtension
      .filter((file) => !TEST_FILE.test(file))
      .flatMap((file) =>
        [".test.ts", ".test.tsx"].map((suffix) => file.replace(EXTENSION, suffix)),
      ),
    (file) => fs.exists(path.join(ROOT, file)).pipe(Effect.orElseSucceed(() => false)),
  );

  const readers = yield* filesNaming(present, ["*.test.ts", "*.test.tsx", ":(exclude).repos"]);

  const scriptImports = yield* filesNaming(code, [
    "scripts",
    "tools",
    ":(exclude)*.test.ts",
    ":(exclude)*.test.tsx",
  ]);

  const scriptTests =
    code.some((file) => SCRIPT_TESTS.test(file)) || scriptImports.length > 0
      ? (yield* gitLines("ls-files", "--", "scripts", "tools")).filter((file) =>
          TEST_FILE.test(file),
        )
      : [];

  const files = [
    ...new Set([...withExtension, ...siblings, ...readers, ...scriptTests]),
  ].toSorted();

  if (files.length === 0) return undefined;

  const step: Step = {
    name: `test (tests related to ${present.length} changed files)`,
    args: ["vp", "test", "related", "--run", "--passWithNoTests", ...files],
  };

  return step;
});

type CheckPlan = {
  header: string;
  base: string;
  key: string;
  steps: ReadonlyArray<Step>;
  skipped: ReadonlyArray<string>;
  timeoutSeconds: number;
};

/**
 * Run the planned steps, print their summary, save their full output to `LAST_LOG` and cache the result unless a step timed out. The caller holds the machine lock until this returns.
 *
 * @returns Nothing when every step passed, `CliExit` when one did not, or `InvalidEnvNumberError` when `CHECK_CHANGED_CONCURRENCY` is invalid.
 */
const runPlannedSteps = Effect.fn("runPlannedSteps")(function* ({
  header,
  base,
  key,
  steps,
  skipped,
  timeoutSeconds,
}: CheckPlan) {
  const fs = yield* FileSystem.FileSystem;

  const concurrency = yield* Effect.fromResult(
    positiveIntegerFromEnv(
      "CHECK_CHANGED_CONCURRENCY",
      defaultConcurrency(
        availableParallelism(),
        process.platform === "darwin" ? totalmem() : process.availableMemory(),
      ),
    ),
  );

  yield* Console.log(`check:changed: up to ${concurrency} steps at once`);

  const results = yield* Effect.forEach(steps, (step) => runStep(step, timeoutSeconds), {
    concurrency,
  });

  const failed = results.some((result) => result.outcome !== "pass");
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
    failed &&
    !(yield* fs
      .exists(path.join(ROOT, "site", "node_modules", "astro", "package.json"))
      .pipe(Effect.orElseSucceed(() => false)))
  ) {
    summary.push(
      "  Install the landing page dependencies with pnpm -C site install --frozen-lockfile.",
    );
  }

  for (const note of skipped) summary.push(`  skipped  ${note}`);

  yield* Console.log(`\n${summary.join("\n")}`);

  const failedOutput = results.flatMap((result) =>
    result.outcome === "pass" ? [] : [...result.output, ""],
  );

  const log = [header, ...results.flatMap((result) => result.output), "", ...summary];
  const notCached = yield* uncacheableReason(base, key, results);

  if (notCached !== undefined) {
    yield* Console.log(`  ${failed ? "failure" : "pass"} not cached: ${notCached}`);
  }

  yield* recordRun(
    log,
    notCached === undefined
      ? { key, passed: !failed, output: [...failedOutput, ...summary] }
      : undefined,
  );

  if (failed) return yield* new CliExit({ exitCode: 1 });
});

/**
 * Decide whether a finished run can be replayed: not when a step timed out, which says more about the machine than the inputs, nor when the inputs changed during the run.
 *
 * @returns `undefined` when the run can be cached, or the reason it cannot.
 */
const uncacheableReason = Effect.fnUntraced(function* (
  base: string,
  key: string,
  results: ReadonlyArray<StepResult>,
) {
  if (results.some((result) => result.outcome === "TIMEOUT")) return "a step timed out";

  const finalKey = yield* Effect.all([listChangedFiles(base), resolveReactDoctorScope(base)]).pipe(
    Effect.flatMap(([{ files }, scope]) => inputKey(base, files, scope)),
    Effect.result,
  );

  if (Result.isFailure(finalKey)) return finalKey.failure.message;

  return finalKey.success === key ? undefined : "files changed during the run";
});

/**
 * Print the recorded output of the last run, whose inputs match the current ones.
 *
 * @returns Nothing when that run passed, or `CliExit` when it failed.
 */
const replayRun = Effect.fn("replayRun")(function* ({ passed, output }: CacheEntry) {
  if (passed) {
    yield* Console.log("Nothing changed since the last passing run.\n");
    yield* Console.log(output.join("\n"));

    return yield* Console.log(`\nFull output: ${LAST_LOG}`);
  }

  yield* Console.log("Nothing changed since the last failing run; its failed steps were:\n");
  yield* Console.log(output.join("\n"));
  yield* Console.log(
    `\nFull output: ${LAST_LOG}\ncheck:changed: inputs unchanged since this failure; fix something or pass --force to re-run.`,
  );

  return yield* new CliExit({ exitCode: 1 });
});

/**
 * List the files that differ from `base`, tracked or untracked.
 *
 * @returns The untracked files, the `git diff --name-status` lines and every changed file sorted, or `CheckInputError` when git fails.
 */
const listChangedFiles = Effect.fn("listChangedFiles")(function* (base: string) {
  const untracked = yield* gitLines(
    "ls-files",
    "--others",
    "--exclude-standard",
    ...REPO_FILES_PATHSPEC,
  );

  const changed = yield* gitLines(
    "diff",
    "--name-only",
    "--no-renames",
    base,
    ...REPO_FILES_PATHSPEC,
  );

  const statuses = yield* gitLines(
    "diff",
    "--name-status",
    "--no-renames",
    base,
    ...REPO_FILES_PATHSPEC,
  );

  const files = [...new Set([...changed, ...untracked])].toSorted();

  return { untracked, statuses, files };
});

const checkChanged = Effect.fn("checkChanged")(function* (ref: string, force: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const base = yield* mergeBase(ref);
  const shortBase = base.slice(0, 12);
  const { untracked, statuses, files } = yield* listChangedFiles(base);

  if (files.length === 0)
    return yield* Console.log(`check:changed: no changes since ${shortBase}.`);

  const reactDoctorScope = yield* resolveReactDoctorScope(base);

  const cache = force
    ? undefined
    : yield* readCache(CACHE).pipe(
        Effect.catchTag("CheckCacheError", (error) =>
          Effect.as(Console.warn(`check:changed: ${error.message}`), undefined),
        ),
      );

  const key = yield* inputKey(base, files, reactDoctorScope);

  if (cache?.key === key) return yield* replayRun(cache);

  const convexFileAddedOrDeleted =
    untracked.some((file) => file.startsWith("convex/")) ||
    statuses.some((line) => /^[AD]\tconvex\//u.test(line));

  if (convexFileAddedOrDeleted) yield* checkConvexGeneratedModules(ROOT);

  const timeoutSeconds = yield* Effect.fromResult(
    positiveNumberFromEnv("CHECK_CHANGED_TIMEOUT", 900),
  );

  const header = `check:changed: ${files.length} files since ${shortBase}`;

  yield* Console.log(header);

  const present = yield* Effect.filter(files, (file) =>
    fs.exists(path.join(ROOT, file)).pipe(Effect.orElseSucceed(() => false)),
  );

  const formatted = present.filter((file) => FORMATTABLE.test(file) && !FORMAT_IGNORED.test(file));
  const codeChanged = files.some((file) => CODE.test(file));
  const configChanged = files.some((file) => CONFIG.test(file));
  const docsOnly = files.every((file) => DOCS.test(file));

  const deleted = statuses.some((line) => line.startsWith("D\t"));

  const nonDocDeleted = statuses.some(
    (line) => line.startsWith("D\t") && !DOCS.test(line.slice(2)),
  );

  const addedOrDeleted =
    untracked.length > 0 || deleted || statuses.some((line) => line.startsWith("A\t"));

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
    const tests = yield* planTests({
      present,
      runAll: configChanged || nonDocDeleted || (codeChanged && convexFileAddedOrDeleted),
    });

    if (codeChanged || configChanged) {
      steps.push(
        {
          name: "lint and typecheck (all files; a type change can break any file)",
          args: [
            "effect-tsgo",
            "vp",
            "lint",
            "--deny-warnings",
            "--report-unused-disable-directives-severity=error",
          ],
        },
        ...(tests === undefined ? [] : [tests]),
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
        yield* writeReactDoctorFiles(reactDoctorFilesPath, present);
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

      if (tests === undefined)
        skipped.push("tests: no code or config changed, and no test reads the changed files");
      else steps.push(tests);
    }

    if (addedOrDeleted || configChanged) {
      steps.push({ name: "fallow dead-code", args: ["fallow", "dead-code"] });
    } else {
      skipped.push("fallow: no file added or deleted");
    }
  }

  if (docsOnly) skipped.push("tests: documentation only");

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

  yield* acquireMachineLock(LOCK, ROOT, (holder) => {
    console.log(
      `check:changed: waiting for the run in ${holder.label} (pid ${holder.pid}); two at once exhaust memory.`,
    );
  });

  yield* runPlannedSteps({ header, base, key, steps, skipped, timeoutSeconds });
}, Effect.scoped);

const checkChangedCommand = Command.make(
  "check-changed",
  {
    ref: Argument.String("ref").pipe(
      Argument.withDescription("Git ref to compare with, from its merge base with HEAD."),
      Argument.withDefault("origin/main"),
    ),
    force: Flag.Boolean("force").pipe(
      Flag.withDescription(
        "Run every step even when nothing changed since the last run, as after a flaky failure or a change outside the repository.",
      ),
      Flag.withDefault(false),
      Flag.withoutNegation,
    ),
  },
  ({ ref, force }) => checkChanged(ref, force),
).pipe(Command.withDescription("Run the checks that the changes since a ref need."));

const exitWithFailure = ({ message }: { readonly message: string }) =>
  exitWith(1)({ message: `check:changed: ${message}` });

runScript(
  runCommandLine(checkChangedCommand).pipe(
    Effect.catchTags({
      CheckInputError: exitWithFailure,
      ConvexModulesOutOfDateError: exitWithFailure,
      ConvexModulesReadError: exitWithFailure,
      InvalidEnvNumberError: exitWithFailure,
      LockReadError: exitWithFailure,
      LockWriteError: exitWithFailure,
    }),
  ),
);

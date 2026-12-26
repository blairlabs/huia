/// <reference types="node" />
import { createHash } from "node:crypto";
import { availableParallelism, tmpdir, totalmem } from "node:os";
import path from "node:path";
import { Console, Data, Effect, FileSystem, Option, Predicate, Result, Stream } from "effect";
import type { PlatformError } from "effect";
import { Argument, Command } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { readCache } from "./lib/checkCache.ts";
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

const CONFIG =
  /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|vite\.config\.ts|vitest\.config\.ts|tsconfig\.json|convex\/tsconfig\.json|shared\/tsconfig\.json|tools\/oxlint\/tsconfig\.anti-slop\.json|\.fallowrc\.json|doctor\.config\.jsonc)$/u;

/**
 * Files outside the module graph `vp test related` walks: test setup, generated Convex code, the schema every Convex test loads, and code that tests reach by spawning a process or reading from disk. A spawned script's imports are outside the graph too, so `shared/`, `convex/dev/` and `convex/lib/stripeApiVersion.ts`, which the scripts import, also run every test, as do `src/routes/__root.tsx` and `convex/betterAuth/schema.ts`, which tests read as text. A change to one runs every test, as does a change to any file that is neither code nor docs, because a test can read it from disk, as tests read `src/styles.css` and the workflows.
 */
const TESTS_ALL =
  /^(?:convex\/test\/|convex\/_generated\/|convex\/schema\.ts$|convex\/dev\/|convex\/lib\/stripeApiVersion\.ts$|convex\/betterAuth\/schema\.ts$|src\/routes\/__root\.tsx$|shared\/|scripts\/|deploy\/|tools\/)|(?:testHelper|test-helper)[^/]*$/u;

const FORMAT_IGNORED =
  /^\.agents\/|^\.claude\/skills\/|^tools\/oxlint\/anti-slop\/|_generated\/|^src\/routeTree\.gen\.ts$|^site\/pnpm-lock\.yaml$/u;

const ANTI_SLOP_TSCONFIG = "tools/oxlint/tsconfig.anti-slop.json";
const CACHE = path.join(ROOT, "node_modules/.cache/check-changed.json");
const LOCK = path.join(tmpdir(), "huia-check-changed.lock");
const REPO_FILES_PATHSPEC = ["--", ".", ":(exclude).repos"] as const;

type Step = { name: string; args: ReadonlyArray<string> };

type Outcome = "pass" | "FAIL" | "TIMEOUT";

type StepResult = { name: string; outcome: Outcome; time: string };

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

  for (const file of files) {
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

/** Record a passing run. A cache that cannot be written is only a warning, because the checks still passed. */
const writeCache = Effect.fn("writeCache")(
  function* (key: string, summary: ReadonlyArray<string>) {
    const fs = yield* FileSystem.FileSystem;
    const temp = `${CACHE}.${process.pid}`;

    yield* fs.makeDirectory(path.dirname(CACHE), { recursive: true });
    yield* fs.writeFileString(temp, JSON.stringify({ key, summary }));
    yield* fs.rename(temp, CACHE);
  },
  Effect.catchTag("PlatformError", (error) =>
    Console.warn(`  pass not cached: ${platformMessage(error)}`),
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
  let pending = "";

  const write = (chunk: string) => {
    const lines = `${pending}${chunk}`.split("\n");
    pending = lines.pop() ?? "";

    for (const line of lines) console.log(`[${step.name}] ${line}`);
  };

  const passed = yield* runStepProcess(step, write).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.as(Console.log(`[${step.name}] ${platformMessage(error)}`), false),
    ),
    Effect.timeoutOption(timeoutSeconds * 1000),
  );

  if (pending !== "") yield* Console.log(`[${step.name}] ${pending}`);

  const outcome: Outcome = Option.match(passed, {
    onNone: () => "TIMEOUT",
    onSome: (ok) => (ok ? "pass" : "FAIL"),
  });

  const time = Option.isNone(passed)
    ? `killed after ${timeoutSeconds}s`
    : `${((performance.now() - started) / 1000).toFixed(1)}s`;

  yield* Console.log(`> ${step.name}  ${outcome}  ${time}`);

  const result: StepResult = { name: step.name, outcome, time };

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

type CheckPlan = {
  base: string;
  files: ReadonlyArray<string>;
  key: string;
  steps: ReadonlyArray<Step>;
  skipped: ReadonlyArray<string>;
  timeoutSeconds: number;
};

/**
 * Run the planned steps, print their summary and cache a pass. The caller holds the machine lock until this returns.
 *
 * @returns Nothing when every step passed, `CliExit` when one did not, or `InvalidEnvNumberError` when `CHECK_CHANGED_CONCURRENCY` is invalid.
 */
const runPlannedSteps = Effect.fn("runPlannedSteps")(function* ({
  base,
  files,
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

  if (failed) return yield* new CliExit({ exitCode: 1 });

  const finalKey = yield* resolveReactDoctorScope(base).pipe(
    Effect.flatMap((scope) => inputKey(base, files, scope)),
    Effect.result,
  );

  if (Result.isSuccess(finalKey) && finalKey.success === key) {
    return yield* writeCache(key, summary);
  }

  const reason = Result.isFailure(finalKey)
    ? finalKey.failure.message
    : "files changed during the run";

  yield* Console.log(`  pass not cached: ${reason}`);
});

const checkChanged = Effect.fn("checkChanged")(function* (ref: string) {
  const fs = yield* FileSystem.FileSystem;
  const base = yield* mergeBase(ref);
  const shortBase = base.slice(0, 12);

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

  if (files.length === 0)
    return yield* Console.log(`check:changed: no changes since ${shortBase}.`);

  const reactDoctorScope = yield* resolveReactDoctorScope(base);

  const cache = yield* readCache(CACHE).pipe(
    Effect.catchTag("CheckCacheError", (error) =>
      Effect.as(Console.warn(`check:changed: ${error.message}`), undefined),
    ),
  );

  const key = yield* inputKey(base, files, reactDoctorScope);

  if (cache?.key === key) {
    yield* Console.log("Nothing changed since the last passing run.\n");

    return yield* Console.log(cache.summary.join("\n"));
  }

  const convexFileAddedOrDeleted =
    untracked.some((file) => file.startsWith("convex/")) ||
    statuses.some((line) => /^[AD]\tconvex\//u.test(line));

  if (convexFileAddedOrDeleted) yield* checkConvexGeneratedModules(ROOT);

  const timeoutSeconds = yield* Effect.fromResult(
    positiveNumberFromEnv("CHECK_CHANGED_TIMEOUT", 900),
  );

  yield* Console.log(`check:changed: ${files.length} files since ${shortBase}`);

  const present = yield* Effect.filter(files, (file) =>
    fs.exists(path.join(ROOT, file)).pipe(Effect.orElseSucceed(() => false)),
  );

  const formatted = present.filter((file) => FORMATTABLE.test(file) && !FORMAT_IGNORED.test(file));
  const codeChanged = files.some((file) => CODE.test(file));
  const configChanged = files.some((file) => CONFIG.test(file));
  const docsOnly = files.every((file) => DOCS.test(file));

  const addedOrDeleted =
    untracked.length > 0 ||
    statuses.some((line) => line.startsWith("A\t") || line.startsWith("D\t"));

  const steps: Step[] = [];
  const skipped: string[] = [];

  /** `vp test related` cannot find the tests that import a deleted file, so a deletion runs every test. */
  const codeDeleted = statuses.some((line) => line.startsWith("D\t") && CODE.test(line.slice(2)));

  const testsAll =
    configChanged ||
    convexFileAddedOrDeleted ||
    codeDeleted ||
    files.some((file) => TESTS_ALL.test(file) || !(CODE.test(file) || DOCS.test(file)));

  const testStep: Step = testsAll
    ? { name: "test (all files)", args: ["vp", "test", "run"] }
    : {
        name: "test (related to changed files)",
        args: [
          "vp",
          "test",
          "related",
          "--run",
          "--passWithNoTests",
          ...present.filter((file) => CODE.test(file)),
        ],
      };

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
            "effect-tsgo",
            "vp",
            "lint",
            "--deny-warnings",
            "--report-unused-disable-directives-severity=error",
          ],
        },
        testStep,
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

  yield* acquireMachineLock(LOCK, ROOT, (holder) => {
    console.log(
      `check:changed: waiting for the run in ${holder.label} (pid ${holder.pid}); two at once exhaust memory.`,
    );
  });

  yield* runPlannedSteps({ base, files, key, steps, skipped, timeoutSeconds });
}, Effect.scoped);

const checkChangedCommand = Command.make(
  "check-changed",
  {
    ref: Argument.String("ref").pipe(
      Argument.withDescription("Git ref to compare with, from its merge base with HEAD."),
      Argument.withDefault("origin/main"),
    ),
  },
  ({ ref }) => checkChanged(ref),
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

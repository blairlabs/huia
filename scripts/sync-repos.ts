/// <reference types="node" />
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { Data, Match, Result } from "effect";
import { z } from "zod";
import { parseJson } from "../shared/json.ts";
import { runCommand } from "./lib/runCommand.ts";
import { runScriptEffect } from "./lib/runScriptEffect.ts";

// Adapted from T3 Code (MIT): https://github.com/pingdotgg/t3code/blob/main/scripts/sync-reference-repos.ts

const ROOT = path.resolve(import.meta.dirname, "..");
const REPO_URL = "https://github.com/Effect-TS/effect.git";
const REPO_PREFIX = ".repos/effect";
const MANIFEST_PATH = "node_modules/effect/package.json";
const TAG_PREFIX = "effect@";

const packageVersionSchema = z.object({
  version: z.string().min(1),
});

class SyncRepoInputError extends Data.TaggedError("SyncRepoInputError")<{
  readonly operation: "parseArgs" | "resolveRef";
  readonly reason: "UnknownFlag" | "ReadFailed" | "InvalidJson" | "MissingVersion";
  readonly detail: string;
  readonly cause?: unknown;
}> {}

class SyncRepoDirtyError extends Data.TaggedError("SyncRepoDirtyError")<{
  readonly operation: "ensureCleanTarget";
  readonly reason: "DirtyTarget";
  readonly prefix: string;
}> {}

class SyncRepoGitError extends Data.TaggedError("SyncRepoGitError")<{
  readonly operation: "runGit" | "verifyStagedTree";
  readonly reason: "MissingExecutable" | "CommandFailed" | "TreeMismatch";
  readonly command: string;
  readonly ref: string;
  readonly exitCode: number | null;
  readonly detail: string;
}> {}

class SyncRepoFileSystemError extends Data.TaggedError("SyncRepoFileSystemError")<{
  readonly operation: "createTempDir" | "replaceVendoredFiles" | "cleanupTempDir";
  readonly reason: "FileSystemFailed";
  readonly prefix: string;
  readonly cause: unknown;
}> {}

type SyncRepoError =
  | SyncRepoInputError
  | SyncRepoDirtyError
  | SyncRepoGitError
  | SyncRepoFileSystemError;

/**
 * Resolve the upstream Effect tag ref from `node_modules/effect/package.json`.
 *
 * @returns The upstream tag ref (e.g. `effect@4.2.1`), or `SyncRepoInputError` when the manifest cannot be read, parsed, or lacks a version string.
 */
function resolveEffectRef(): Result.Result<string, SyncRepoInputError> {
  const sourcePath = path.join(ROOT, MANIFEST_PATH);
  let raw: string;

  try {
    raw = readFileSync(sourcePath, "utf8");
  } catch (cause) {
    return Result.fail(
      new SyncRepoInputError({
        operation: "resolveRef",
        reason: "ReadFailed",
        detail: sourcePath,
        cause,
      }),
    );
  }

  const json = parseJson(raw);

  if (Result.isFailure(json)) {
    return Result.fail(
      new SyncRepoInputError({
        operation: "resolveRef",
        reason: "InvalidJson",
        detail: sourcePath,
        cause: json.failure,
      }),
    );
  }

  const parsed = packageVersionSchema.safeParse(json.success);

  if (!parsed.success) {
    return Result.fail(
      new SyncRepoInputError({
        operation: "resolveRef",
        reason: "MissingVersion",
        detail: sourcePath,
        cause: parsed.error,
      }),
    );
  }

  return Result.succeed(`${TAG_PREFIX}${parsed.data.version}`);
}

/**
 * Run a git command in `cwd` and capture its stdout.
 *
 * @returns Command stdout on exit code 0, or `SyncRepoGitError` when `git` is missing or exits non-zero.
 */
async function runGit(
  ref: string,
  cwd: string,
  args: readonly string[],
): Promise<Result.Result<string, SyncRepoGitError>> {
  const result = await runScriptEffect(runCommand("git", args, { cwd }));

  if (Result.isFailure(result)) {
    return Result.fail(
      new SyncRepoGitError({
        operation: "runGit",
        reason:
          result.failure.reason === "MissingExecutable" ? "MissingExecutable" : "CommandFailed",
        command: args[0] ?? "",
        ref,
        exitCode: null,
        detail: result.failure.message,
      }),
    );
  }

  if (result.success.code !== 0) {
    return Result.fail(
      new SyncRepoGitError({
        operation: "runGit",
        reason: "CommandFailed",
        command: args[0] ?? "",
        ref,
        exitCode: result.success.code,
        detail: result.success.stderr.trim(),
      }),
    );
  }

  return Result.succeed(result.success.stdout);
}

/**
 * Run a filesystem step and wrap thrown errors into `SyncRepoFileSystemError`.
 *
 * @returns The callback result, or `SyncRepoFileSystemError` when the filesystem call throws.
 */
function runFsStep<T>(
  operation: "createTempDir" | "replaceVendoredFiles",
  action: () => T,
): Result.Result<T, SyncRepoFileSystemError> {
  try {
    return Result.succeed(action());
  } catch (cause) {
    return Result.fail(
      new SyncRepoFileSystemError({
        operation,
        reason: "FileSystemFailed",
        prefix: REPO_PREFIX,
        cause,
      }),
    );
  }
}

/**
 * Clone, stage, verify, and commit the upstream Effect snapshot under `.repos/effect`.
 *
 * @returns `undefined` on success or dry-run, or `SyncRepoError` on invalid arguments, dirty target, git/tree verification failure, or filesystem error.
 */
async function syncEffect(argv: readonly string[]): Promise<Result.Result<void, SyncRepoError>> {
  const unknownFlag = argv.find((arg) => arg !== "--dry-run");

  if (unknownFlag !== undefined) {
    return Result.fail(
      new SyncRepoInputError({
        operation: "parseArgs",
        reason: "UnknownFlag",
        detail: unknownFlag,
      }),
    );
  }

  const refResult = resolveEffectRef();

  if (Result.isFailure(refResult)) return Result.fail(refResult.failure);
  const ref = refResult.success;

  const cloneArgs = [
    "clone",
    "--quiet",
    "--depth=1",
    "--no-tags",
    "--single-branch",
    `--branch=${ref}`,
    REPO_URL,
  ] as const;

  if (argv.includes("--dry-run")) {
    console.log(
      `[dry-run] Would sync effect to ${ref} in ${REPO_PREFIX} via: git ${cloneArgs.join(" ")} <temp>`,
    );

    return Result.succeed(undefined);
  }

  const dirtyCheck = await runGit(ref, ROOT, [
    "status",
    "--porcelain=v1",
    "--untracked-files=all",
    "--ignored=matching",
    "--",
    REPO_PREFIX,
  ]);

  if (Result.isFailure(dirtyCheck)) return Result.fail(dirtyCheck.failure);

  if (dirtyCheck.success.trim() !== "") {
    return Result.fail(
      new SyncRepoDirtyError({
        operation: "ensureCleanTarget",
        reason: "DirtyTarget",
        prefix: REPO_PREFIX,
      }),
    );
  }

  console.log(`Syncing effect from ${ref} (shallow clone, no history).`);

  const target = path.join(ROOT, REPO_PREFIX);
  const parentDir = path.dirname(target);

  const tempDirResult = runFsStep("createTempDir", () => {
    mkdirSync(parentDir, { recursive: true });

    return mkdtempSync(path.join(parentDir, ".sync-effect-"));
  });

  if (Result.isFailure(tempDirResult)) return Result.fail(tempDirResult.failure);
  const tempDir = tempDirResult.success;
  const checkout = path.join(tempDir, "checkout");
  let upstreamCommit = "";
  let upstreamTree = "";
  let swapFailure: SyncRepoGitError | SyncRepoFileSystemError | undefined = undefined;
  let cleanupCause: unknown = undefined;

  try {
    const cloneResult = await runGit(ref, ROOT, [...cloneArgs, checkout]);

    if (Result.isFailure(cloneResult)) {
      swapFailure = cloneResult.failure;
    } else {
      const commitResult = await runGit(ref, checkout, ["rev-parse", "HEAD"]);
      const treeResult = await runGit(ref, checkout, ["rev-parse", "HEAD^{tree}"]);

      if (Result.isFailure(commitResult)) {
        swapFailure = commitResult.failure;
      } else if (Result.isFailure(treeResult)) {
        swapFailure = treeResult.failure;
      } else {
        upstreamCommit = commitResult.success.trim();
        upstreamTree = treeResult.success.trim();

        const swapResult = runFsStep("replaceVendoredFiles", () => {
          rmSync(path.join(checkout, ".git"), { recursive: true, force: true });
          rmSync(target, { recursive: true, force: true });
          renameSync(checkout, target);
        });

        if (Result.isFailure(swapResult)) swapFailure = swapResult.failure;
      }
    }
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch (cause) {
      cleanupCause = cause;
    }
  }

  if (swapFailure !== undefined) {
    if (cleanupCause !== undefined) {
      console.error(`Warning: failed to remove temporary directory ${tempDir}:`, cleanupCause);
    }

    return Result.fail(swapFailure);
  }

  if (cleanupCause !== undefined) {
    return Result.fail(
      new SyncRepoFileSystemError({
        operation: "cleanupTempDir",
        reason: "FileSystemFailed",
        prefix: tempDir,
        cause: cleanupCause,
      }),
    );
  }

  const addResult = await runGit(ref, ROOT, ["add", "--all", "--force", "--", REPO_PREFIX]);

  if (Result.isFailure(addResult)) return Result.fail(addResult.failure);

  const stagedTreeResult = await runGit(ref, ROOT, ["write-tree", `--prefix=${REPO_PREFIX}/`]);

  if (Result.isFailure(stagedTreeResult)) return Result.fail(stagedTreeResult.failure);
  const stagedTree = stagedTreeResult.success.trim();

  if (stagedTree !== upstreamTree) {
    return Result.fail(
      new SyncRepoGitError({
        operation: "verifyStagedTree",
        reason: "TreeMismatch",
        command: "write-tree",
        ref,
        exitCode: null,
        detail: `expected ${upstreamTree}, got ${stagedTree}`,
      }),
    );
  }

  const statusResult = await runGit(ref, ROOT, ["status", "--porcelain", "--", REPO_PREFIX]);

  if (Result.isFailure(statusResult)) return Result.fail(statusResult.failure);

  if (statusResult.success.trim() === "") {
    console.log(`effect is already at ${ref}.`);

    return Result.succeed(undefined);
  }

  const message = `chore(repos): sync effect to ${ref}\n\nUpstream: ${REPO_URL} ${upstreamCommit}`;

  const commitResult = await runGit(ref, ROOT, [
    "commit",
    "--quiet",
    "--message",
    message,
    "--",
    REPO_PREFIX,
  ]);

  if (Result.isFailure(commitResult)) return Result.fail(commitResult.failure);

  console.log(`Committed ${REPO_PREFIX} at ${ref} (${upstreamCommit.slice(0, 12)}).`);

  return Result.succeed(undefined);
}

const outcome = await syncEffect(process.argv.slice(2));

if (Result.isFailure(outcome)) {
  const message = Match.value(outcome.failure).pipe(
    Match.tagsExhaustive({
      SyncRepoInputError: ({ reason, detail }) =>
        reason === "UnknownFlag"
          ? `Unknown argument "${detail}". Remove the unsupported argument or pass --dry-run and retry.`
          : `Could not resolve Effect version from ${detail} (${reason}). Run \`pnpm install\` and retry \`pnpm sync:repos\`.`,
      SyncRepoDirtyError: ({ prefix }) =>
        `Refusing to replace ${prefix} because it has local modifications or untracked files. Commit, stash, or discard changes in ${prefix} and retry \`pnpm sync:repos\`.`,
      SyncRepoGitError: ({ command, ref, detail, reason }) => {
        if (reason === "MissingExecutable") {
          return `Could not run git while syncing effect at ${ref} because git is not on PATH. Install git and retry \`pnpm sync:repos\`.`;
        }

        if (reason === "TreeMismatch") {
          return `Staged tree for ${REPO_PREFIX} did not match upstream ${ref} (${detail}). Inspect git status for ${REPO_PREFIX} and retry \`pnpm sync:repos\`.`;
        }

        const suffix = detail === "" ? "" : `: ${detail}`;

        return `git ${command} failed while syncing effect at ${ref}${suffix}. Inspect git status and the upstream ref, then retry \`pnpm sync:repos\`.`;
      },
      SyncRepoFileSystemError: ({ prefix, operation, cause }) => {
        const detail = cause instanceof Error ? cause.message : String(cause);

        return `Filesystem operation ${operation} failed for ${prefix}: ${detail}. Check permissions and retry \`pnpm sync:repos\`.`;
      },
    }),
  );

  console.error(message);
  process.exit(1);
}

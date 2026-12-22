/// <reference types="node" />
import path from "node:path";
import { Console, Data, Effect, Exit, FileSystem, Result } from "effect";
import { Command, Flag } from "effect/cli";
import { z } from "zod";
import { parseJson } from "../shared/json.ts";
import { exitWith, runCommandLine, runScript } from "./lib/cli.ts";
import { failWithErrno } from "./lib/errno.ts";
import { runCommand } from "./lib/runCommand.ts";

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
  readonly operation: "resolveRef";
  readonly reason: "ReadFailed" | "InvalidJson" | "MissingVersion";
  readonly path: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

class SyncRepoDirtyError extends Data.TaggedError("SyncRepoDirtyError")<{
  readonly operation: "ensureCleanTarget";
  readonly reason: "DirtyTarget";
  readonly prefix: string;
  readonly message: string;
}> {}

class SyncRepoGitError extends Data.TaggedError("SyncRepoGitError")<{
  readonly operation: "runGit" | "verifyStagedTree";
  readonly reason: "MissingExecutable" | "CommandFailed" | "TreeMismatch";
  readonly command: string;
  readonly ref: string;
  readonly exitCode: number | null;
  readonly message: string;
  readonly cause?: unknown;
}> {}

class SyncRepoFileSystemError extends Data.TaggedError("SyncRepoFileSystemError")<{
  readonly operation: "createTempDir" | "replaceVendoredFiles" | "cleanupTempDir";
  readonly reason: "FileSystemFailed";
  readonly prefix: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Resolve the upstream Effect tag ref from `node_modules/effect/package.json`.
 *
 * @returns The upstream tag ref (e.g. `effect@4.2.1`), or `SyncRepoInputError` when the manifest cannot be read, parsed, or lacks a version string.
 */
const resolveEffectRef = Effect.fnUntraced(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const sourcePath = path.join(root, MANIFEST_PATH);

  const inputFailure = (reason: SyncRepoInputError["reason"], cause: unknown) =>
    new SyncRepoInputError({
      operation: "resolveRef",
      reason,
      path: sourcePath,
      message: `Could not resolve Effect version from ${sourcePath} (${reason}). Run \`pnpm install\` and retry \`pnpm sync:repos\`.`,
      cause,
    });

  const raw = yield* fs.readFileString(sourcePath).pipe(
    Effect.catchTag(
      "PlatformError",
      failWithErrno(({ cause }) => inputFailure("ReadFailed", cause)),
    ),
  );

  const json = parseJson(raw);

  if (Result.isFailure(json)) return yield* inputFailure("InvalidJson", json.failure);
  const parsed = packageVersionSchema.safeParse(json.success);

  if (!parsed.success) return yield* inputFailure("MissingVersion", parsed.error);

  return `${TAG_PREFIX}${parsed.data.version}`;
});

/**
 * Run a git command in `cwd` and capture its stdout.
 *
 * @returns Command stdout on exit code 0, or `SyncRepoGitError` when `git` is missing or exits non-zero.
 */
const runGit = Effect.fnUntraced(function* (ref: string, cwd: string, args: readonly string[]) {
  const command = args[0] ?? "";

  const commandFailure = (exitCode: number | null, detail: string, cause?: unknown) =>
    new SyncRepoGitError({
      operation: "runGit",
      reason: "CommandFailed",
      command,
      ref,
      exitCode,
      message: `git ${command} failed while syncing effect at ${ref}${detail === "" ? "" : `: ${detail}`}. Inspect git status and the upstream ref, then retry \`pnpm sync:repos\`.`,
      cause,
    });

  const { code, stdout, stderr } = yield* runCommand("git", args, { cwd }).pipe(
    Effect.catchTag("CommandSpawnError", (cause) =>
      Effect.fail(
        cause.reason === "MissingExecutable"
          ? new SyncRepoGitError({
              operation: "runGit",
              reason: "MissingExecutable",
              command,
              ref,
              exitCode: null,
              message: `Could not run git while syncing effect at ${ref} because git is not on PATH. Install git and retry \`pnpm sync:repos\`.`,
              cause,
            })
          : commandFailure(null, cause.message, cause),
      ),
    ),
  );

  if (code !== 0) return yield* commandFailure(code, stderr.trim());

  return stdout;
});

/** Builds the `PlatformError` handler that fails with `SyncRepoFileSystemError` for `prefix`, quoting Node's message. */
function fileSystemFailure(operation: SyncRepoFileSystemError["operation"], prefix: string) {
  return failWithErrno(({ cause }) => {
    const detail = cause instanceof Error ? cause.message : String(cause);

    return new SyncRepoFileSystemError({
      operation,
      reason: "FileSystemFailed",
      prefix,
      message: `Filesystem operation ${operation} failed for ${prefix}: ${detail}. Check permissions and retry \`pnpm sync:repos\`.`,
      cause,
    });
  });
}

const makeTempDir = Effect.fnUntraced(
  function* (parentDir: string) {
    const fs = yield* FileSystem.FileSystem;

    yield* fs.makeDirectory(parentDir, { recursive: true });

    return yield* fs.makeTempDirectory({ directory: parentDir, prefix: ".sync-effect-" });
  },
  Effect.catchTag("PlatformError", fileSystemFailure("createTempDir", REPO_PREFIX)),
);

/**
 * Removes the temporary checkout once the swap has ended with `exit`.
 *
 * @returns Nothing, or `SyncRepoFileSystemError` when it cannot be removed after a successful swap. After a failed one it only warns, so the swap's own failure is the one reported.
 */
const removeTempDir = Effect.fnUntraced(function* (
  tempDir: string,
  exit: Exit.Exit<unknown, unknown>,
) {
  const fs = yield* FileSystem.FileSystem;

  yield* fs.remove(tempDir, { recursive: true, force: true }).pipe(
    Effect.catchTag("PlatformError", fileSystemFailure("cleanupTempDir", tempDir)),
    Effect.catchTag("SyncRepoFileSystemError", (failure) =>
      Exit.isSuccess(exit)
        ? Effect.fail(failure)
        : Console.error(`Warning: failed to remove temporary directory ${tempDir}:`, failure.cause),
    ),
  );
});

/**
 * Replaces `target` with `checkout`, without its Git history. It cannot be interrupted, so a signal never leaves `target` missing.
 *
 * @returns Nothing, or `SyncRepoFileSystemError` when a file cannot be removed or moved.
 */
const replaceVendoredFiles = Effect.fnUntraced(
  function* (checkout: string, target: string) {
    const fs = yield* FileSystem.FileSystem;

    yield* fs.remove(path.join(checkout, ".git"), { recursive: true, force: true });
    yield* fs.remove(target, { recursive: true, force: true });
    yield* fs.rename(checkout, target);
  },
  Effect.catchTag("PlatformError", fileSystemFailure("replaceVendoredFiles", REPO_PREFIX)),
  Effect.uninterruptible,
);

/**
 * Clones `ref` into a temporary directory beside the vendored files, then replaces them with it.
 *
 * @returns The upstream commit and tree, or `SyncRepoGitError` or `SyncRepoFileSystemError` when a git or filesystem step fails.
 */
function vendorSnapshot(root: string, ref: string, cloneArgs: readonly string[]) {
  const target = path.join(root, REPO_PREFIX);

  return Effect.acquireUseRelease(
    makeTempDir(path.dirname(target)),
    Effect.fnUntraced(function* (tempDir) {
      const checkout = path.join(tempDir, "checkout");

      yield* runGit(ref, root, [...cloneArgs, checkout]);
      const commit = yield* runGit(ref, checkout, ["rev-parse", "HEAD"]);
      const tree = yield* runGit(ref, checkout, ["rev-parse", "HEAD^{tree}"]);
      yield* replaceVendoredFiles(checkout, target);

      return { commit: commit.trim(), tree: tree.trim() };
    }),
    removeTempDir,
  );
}

/**
 * Clone, stage, verify, and commit the upstream Effect snapshot under `.repos/effect` in the repository at `root`. With `dryRun` it only prints what it would do.
 *
 * @returns Nothing on success or dry run, `SyncRepoInputError` when the installed Effect version cannot be read, `SyncRepoDirtyError` when the vendored files have local changes, `SyncRepoGitError` when git fails or the staged tree differs from upstream, or `SyncRepoFileSystemError` when the files cannot be replaced.
 */
export const syncEffect = Effect.fn("syncEffect")(function* (
  root: string,
  { dryRun }: { readonly dryRun: boolean },
) {
  const ref = yield* resolveEffectRef(root);

  const cloneArgs = [
    "clone",
    "--quiet",
    "--depth=1",
    "--no-tags",
    "--single-branch",
    `--branch=${ref}`,
    REPO_URL,
  ];

  if (dryRun) {
    yield* Console.log(
      `[dry-run] Would sync effect to ${ref} in ${REPO_PREFIX} via: git ${cloneArgs.join(" ")} <temp>`,
    );

    return;
  }

  const localChanges = yield* runGit(ref, root, [
    "status",
    "--porcelain=v1",
    "--untracked-files=all",
    "--ignored=matching",
    "--",
    REPO_PREFIX,
  ]);

  if (localChanges.trim() !== "") {
    return yield* new SyncRepoDirtyError({
      operation: "ensureCleanTarget",
      reason: "DirtyTarget",
      prefix: REPO_PREFIX,
      message: `Refusing to replace ${REPO_PREFIX} because it has local modifications or untracked files. Commit, stash, or discard changes in ${REPO_PREFIX} and retry \`pnpm sync:repos\`.`,
    });
  }

  yield* Console.log(`Syncing effect from ${ref} (shallow clone, no history).`);
  const upstream = yield* vendorSnapshot(root, ref, cloneArgs);

  yield* runGit(ref, root, ["add", "--all", "--force", "--", REPO_PREFIX]);
  const stagedTree = (yield* runGit(ref, root, ["write-tree", `--prefix=${REPO_PREFIX}/`])).trim();

  if (stagedTree !== upstream.tree) {
    return yield* new SyncRepoGitError({
      operation: "verifyStagedTree",
      reason: "TreeMismatch",
      command: "write-tree",
      ref,
      exitCode: null,
      message: `Staged tree for ${REPO_PREFIX} did not match upstream ${ref} (expected ${upstream.tree}, got ${stagedTree}). Inspect git status for ${REPO_PREFIX} and retry \`pnpm sync:repos\`.`,
    });
  }

  const staged = yield* runGit(ref, root, ["status", "--porcelain", "--", REPO_PREFIX]);

  if (staged.trim() === "") {
    yield* Console.log(`effect is already at ${ref}.`);

    return;
  }

  yield* runGit(ref, root, [
    "commit",
    "--quiet",
    "--message",
    `chore(repos): sync effect to ${ref}\n\nUpstream: ${REPO_URL} ${upstream.commit}`,
    "--",
    REPO_PREFIX,
  ]);

  yield* Console.log(`Committed ${REPO_PREFIX} at ${ref} (${upstream.commit.slice(0, 12)}).`);
});

const syncRepos = Command.make(
  "sync-repos",
  {
    dryRun: Flag.Boolean("dry-run").pipe(
      Flag.withDescription("Print what would be synced without changing anything."),
      Flag.withDefault(false),
      Flag.withoutNegation,
    ),
  },
  ({ dryRun }) => syncEffect(ROOT, { dryRun }),
).pipe(
  Command.withDescription("Vendor the source of the installed Effect version in .repos/effect."),
);

if (import.meta.main) {
  runScript(
    runCommandLine(syncRepos).pipe(
      Effect.catchTags({
        SyncRepoInputError: exitWith(1),
        SyncRepoDirtyError: exitWith(1),
        SyncRepoGitError: exitWith(1),
        SyncRepoFileSystemError: exitWith(1),
      }),
    ),
  );
}

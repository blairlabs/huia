/// <reference types="node" />
import path from "node:path";
import { Console, Data, Effect, Exit, FileSystem, Result, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import { parseJson } from "../shared/json.ts";
import { exitWith, runCommandLine, runScript } from "./lib/cli.ts";
import { failWithErrno } from "./lib/errno.ts";
import { runCommand } from "./lib/runCommand.ts";

// Adapted from T3 Code (MIT): https://github.com/pingdotgg/t3code/blob/main/scripts/sync-reference-repos.ts

const ROOT = path.resolve(import.meta.dirname, "..");

/** An upstream repository to vendor at `ref` under `prefix`. */
type ReferenceRepo = {
  readonly name: string;
  readonly url: string;
  readonly ref: string;
  readonly prefix: string;
};

const decodePackageVersion = Schema.decodeUnknownEffect(
  Schema.Struct({ version: Schema.NonEmptyString }),
);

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

class SyncRepoLinkedError extends Data.TaggedError("SyncRepoLinkedError")<{
  readonly operation: "ensureOwnTarget";
  readonly reason: "LinkedTarget";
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
  readonly operation: "inspectTarget" | "createTempDir" | "replaceVendoredFiles" | "cleanupTempDir";
  readonly reason: "FileSystemFailed";
  readonly prefix: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Read the version of `packageName` installed in `node_modules`.
 *
 * @returns The version (e.g. `4.2.1`), or `SyncRepoInputError` when the package's manifest cannot be read, parsed, or lacks a version string.
 */
const readInstalledVersion = Effect.fnUntraced(function* (root: string, packageName: string) {
  const fs = yield* FileSystem.FileSystem;
  const sourcePath = path.join(root, "node_modules", packageName, "package.json");

  const inputFailure = (reason: SyncRepoInputError["reason"], cause: unknown) =>
    new SyncRepoInputError({
      operation: "resolveRef",
      reason,
      path: sourcePath,
      message: `Could not read the installed version from ${sourcePath} (${reason}). Run \`pnpm install\` and retry \`pnpm sync:repos\`.`,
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

  const { version } = yield* decodePackageVersion(json.success).pipe(
    Effect.catchTag("SchemaError", (error) => Effect.fail(inputFailure("MissingVersion", error))),
  );

  return version;
});

/**
 * Lists the repositories to vendor in the repository at `root`.
 *
 * @returns Each repository at the ref to vendor, or `SyncRepoInputError` when an installed version cannot be read.
 */
const resolveReferenceRepos = Effect.fnUntraced(function* (root: string) {
  const repos: readonly ReferenceRepo[] = [
    {
      name: "effect",
      url: "https://github.com/Effect-TS/effect.git",
      ref: `effect@${yield* readInstalledVersion(root, "effect")}`,
      prefix: ".repos/effect",
    },
    {
      name: "alchemy",
      url: "https://github.com/alchemy-run/alchemy.git",
      ref: `v${yield* readInstalledVersion(root, "alchemy")}`,
      prefix: ".repos/alchemy",
    },
  ];

  return repos;
});

/**
 * Run a git command in `cwd` and capture its stdout.
 *
 * @returns Command stdout on exit code 0, or `SyncRepoGitError` when `git` is missing or exits non-zero.
 */
const runGit = Effect.fnUntraced(function* (
  { name, ref }: ReferenceRepo,
  cwd: string,
  args: readonly string[],
) {
  const command = args[0] ?? "";

  const commandFailure = (exitCode: number | null, detail: string, cause?: unknown) =>
    new SyncRepoGitError({
      operation: "runGit",
      reason: "CommandFailed",
      command,
      ref,
      exitCode,
      message: `git ${command} failed while syncing ${name} at ${ref}${detail === "" ? "" : `: ${detail}`}. Inspect git status and the upstream ref, then retry \`pnpm sync:repos\`.`,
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
              message: `Could not run git while syncing ${name} at ${ref} because git is not on PATH. Install git and retry \`pnpm sync:repos\`.`,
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
  function* (root: string, { name, prefix }: ReferenceRepo) {
    const fs = yield* FileSystem.FileSystem;
    const parentDir = path.dirname(path.join(root, prefix));

    yield* fs.makeDirectory(parentDir, { recursive: true });

    return yield* fs.makeTempDirectory({ directory: parentDir, prefix: `.sync-${name}-` });
  },
  (effect, _root, { prefix }) =>
    Effect.catchTag(effect, "PlatformError", fileSystemFailure("createTempDir", prefix)),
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
 * Replaces the files vendored for `repo` with `checkout`, without its Git history. It cannot be interrupted, so a signal never leaves them missing.
 *
 * @returns Nothing, or `SyncRepoFileSystemError` when a file cannot be removed or moved.
 */
const replaceVendoredFiles = Effect.fnUntraced(
  function* (root: string, { prefix }: ReferenceRepo, checkout: string) {
    const fs = yield* FileSystem.FileSystem;
    const target = path.join(root, prefix);

    yield* fs.remove(path.join(checkout, ".git"), { recursive: true, force: true });
    yield* fs.remove(target, { recursive: true, force: true });
    yield* fs.rename(checkout, target);
  },
  (effect, _root, { prefix }) =>
    Effect.catchTag(effect, "PlatformError", fileSystemFailure("replaceVendoredFiles", prefix)),
  Effect.uninterruptible,
);

/**
 * Drops the submodules from the index of `checkout`. A clone leaves their directories empty, so the vendored files never contain them.
 *
 * @returns The upstream tree without its submodules, or `SyncRepoGitError` when a git step fails.
 */
const writeTreeWithoutSubmodules = Effect.fnUntraced(function* (
  repo: ReferenceRepo,
  checkout: string,
) {
  const entries = yield* runGit(repo, checkout, ["ls-files", "--stage", "-z"]);

  const submodules = entries
    .split("\0")
    .filter((entry) => entry.startsWith("160000 "))
    .map((entry) => entry.slice(entry.indexOf("\t") + 1));

  yield* runGit(repo, checkout, ["update-index", "--force-remove", "--", ...submodules]);

  return (yield* runGit(repo, checkout, ["write-tree"])).trim();
});

/**
 * Clones `repo` into a temporary directory beside the vendored files, then replaces them with it.
 *
 * @returns The upstream commit and its tree without submodules, or `SyncRepoGitError` or `SyncRepoFileSystemError` when a git or filesystem step fails.
 */
function vendorSnapshot(root: string, repo: ReferenceRepo, cloneArgs: readonly string[]) {
  return Effect.acquireUseRelease(
    makeTempDir(root, repo),
    Effect.fnUntraced(function* (tempDir) {
      const checkout = path.join(tempDir, "checkout");

      yield* runGit(repo, root, [...cloneArgs, checkout]);
      const commit = yield* runGit(repo, checkout, ["rev-parse", "HEAD"]);
      const tree = yield* writeTreeWithoutSubmodules(repo, checkout);
      yield* replaceVendoredFiles(root, repo, checkout);

      return { commit: commit.trim(), tree };
    }),
    removeTempDir,
  );
}

/**
 * Clone, stage, verify, and commit the snapshot of `repo` in the repository at `root`. With `dryRun` it only prints what it would do.
 *
 * @returns Nothing on success or dry run, `SyncRepoDirtyError` when the vendored files have local changes, `SyncRepoLinkedError` when `.repos` links to another checkout's copy, `SyncRepoGitError` when git fails or the staged tree differs from upstream, or `SyncRepoFileSystemError` when the files cannot be replaced.
 */
const syncRepo = Effect.fn("syncRepo")(function* (
  root: string,
  repo: ReferenceRepo,
  { dryRun }: { readonly dryRun: boolean },
) {
  const { name, url, ref, prefix } = repo;

  const cloneArgs = [
    "clone",
    "--quiet",
    "--depth=1",
    "--no-tags",
    "--single-branch",
    `--branch=${ref}`,
    url,
  ];

  if (dryRun) {
    yield* Console.log(
      `[dry-run] Would sync ${name} to ${ref} in ${prefix} via: git ${cloneArgs.join(" ")} <temp>`,
    );

    return;
  }

  const fs = yield* FileSystem.FileSystem;
  const reposDir = path.dirname(path.join(root, prefix));

  const reposType = yield* fs.lstat(reposDir).pipe(
    Effect.map((info) => info.type),
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("Missing" as const)),
    Effect.catchTag("PlatformError", fileSystemFailure("inspectTarget", prefix)),
  );

  if (reposType === "SymbolicLink") {
    return yield* new SyncRepoLinkedError({
      operation: "ensureOwnTarget",
      reason: "LinkedTarget",
      prefix,
      message: `Refusing to replace ${prefix} because .repos links to the main checkout's copy, which setup-worktree.sh shares with linked worktrees. Run \`pnpm sync:repos\` in the main checkout, or run \`rm .repos && git sparse-checkout disable\` here and retry.`,
    });
  }

  const localChanges = yield* runGit(repo, root, [
    "status",
    "--porcelain=v1",
    "--untracked-files=all",
    "--ignored=matching",
    "--",
    prefix,
  ]);

  if (localChanges.trim() !== "") {
    return yield* new SyncRepoDirtyError({
      operation: "ensureCleanTarget",
      reason: "DirtyTarget",
      prefix,
      message: `Refusing to replace ${prefix} because it has local modifications or untracked files. Commit, stash, or discard changes in ${prefix} and retry \`pnpm sync:repos\`.`,
    });
  }

  yield* Console.log(`Syncing ${name} from ${ref} (shallow clone, no history).`);
  const upstream = yield* vendorSnapshot(root, repo, cloneArgs);

  yield* runGit(repo, root, ["add", "--all", "--force", "--", prefix]);
  const stagedTree = (yield* runGit(repo, root, ["write-tree", `--prefix=${prefix}/`])).trim();

  if (stagedTree !== upstream.tree) {
    return yield* new SyncRepoGitError({
      operation: "verifyStagedTree",
      reason: "TreeMismatch",
      command: "write-tree",
      ref,
      exitCode: null,
      message: `Staged tree for ${prefix} did not match upstream ${ref} without its submodules (expected ${upstream.tree}, got ${stagedTree}). Inspect git status for ${prefix} and retry \`pnpm sync:repos\`.`,
    });
  }

  const staged = yield* runGit(repo, root, ["status", "--porcelain", "--", prefix]);

  if (staged.trim() === "") {
    yield* Console.log(`${name} is already at ${ref}.`);

    return;
  }

  yield* runGit(repo, root, [
    "commit",
    "--quiet",
    "--message",
    `chore(repos): sync ${name} to ${ref}\n\nUpstream: ${url} ${upstream.commit}`,
    "--",
    prefix,
  ]);

  yield* Console.log(`Committed ${prefix} at ${ref} (${upstream.commit.slice(0, 12)}).`);
});

/**
 * Vendors each reference repository under `.repos` in the repository at `root`, one commit each. With `dryRun` it only prints what it would do.
 *
 * @returns Nothing on success or dry run, `SyncRepoInputError` when an installed version cannot be read, or the first repository's `SyncRepoDirtyError`, `SyncRepoLinkedError`, `SyncRepoGitError` or `SyncRepoFileSystemError`, which leaves the later ones as they were.
 */
export const syncRepos = Effect.fn("syncRepos")(function* (
  root: string,
  options: { readonly dryRun: boolean },
) {
  for (const repo of yield* resolveReferenceRepos(root)) {
    yield* syncRepo(root, repo, options);
  }
});

const syncReposCommand = Command.make(
  "sync-repos",
  {
    dryRun: Flag.Boolean("dry-run").pipe(
      Flag.withDescription("Print what would be synced without changing anything."),
      Flag.withDefault(false),
      Flag.withoutNegation,
    ),
  },
  ({ dryRun }) => syncRepos(ROOT, { dryRun }),
).pipe(
  Command.withDescription(
    "Vendor the source of the installed Effect and Alchemy versions in .repos.",
  ),
);

if (import.meta.main) {
  runScript(
    runCommandLine(syncReposCommand).pipe(
      Effect.catchTags({
        SyncRepoInputError: exitWith(1),
        SyncRepoDirtyError: exitWith(1),
        SyncRepoLinkedError: exitWith(1),
        SyncRepoGitError: exitWith(1),
        SyncRepoFileSystemError: exitWith(1),
      }),
    ),
  );
}

import { Data, Result } from "effect";
import type { Id } from "@/convex/_generated/dataModel";
import { isUserFacingConvexError } from "@/lib/errors";
import { postToUploadUrl } from "@/lib/upload-storage";
import type { UploadStorageFailed } from "@/lib/upload-storage";

/** Presigned upload URL and workflow-specific context returned by `prepare` before uploading bytes. */
export type UploadPrepareResult<TContext> = {
  uploadUrl: string;
  context: TContext;
};

/** Arguments passed to `commit` after uploading a file to Convex storage. */
export type UploadCommitArgs<TContext> = {
  file: File;
  storageId: Id<"_storage">;
  context: TContext;
};

/** Arguments passed to `cleanup` when `commit` fails after the file was already stored. */
export type UploadCleanupArgs<TContext> = UploadCommitArgs<TContext>;

/** Failure returned by a workflow step callback when its adapter operation fails. */
export class UploadStepFailed extends Data.TaggedError("UploadStepFailed")<{
  readonly operation: "prepare" | "commit";
  readonly cause: unknown;
}> {}

/** Three-stage upload contract (`prepare`, `commit`, and optional best-effort `cleanup` on commit failure). */
export type UploadWorkflow<TContext, TResult> = {
  prepare: (file: File) => Promise<Result.Result<UploadPrepareResult<TContext>, UploadStepFailed>>;
  commit: (args: UploadCommitArgs<TContext>) => Promise<Result.Result<TResult, UploadStepFailed>>;
  cleanup?: (args: UploadCleanupArgs<TContext>) => Promise<void>;
};

/** Translates a user-facing Convex mutation rejection into an `UploadStepFailed`; unexpected failures reject unchanged. */
export async function uploadStep<A>(
  operation: UploadStepFailed["operation"],
  call: () => Promise<A>,
): Promise<Result.Result<A, UploadStepFailed>> {
  try {
    return Result.succeed(await call());
  } catch (cause) {
    if (!isUserFacingConvexError(cause)) throw cause;

    return Result.fail(new UploadStepFailed({ operation, cause }));
  }
}

/** Failure returned when a workflow prepare or commit step rejects. */
export class UploadFileFailed extends Data.TaggedError("UploadFileFailed")<{
  readonly operation: "uploadFileWithWorkflow";
  readonly reason: "PrepareFailed" | "CommitFailed";
  readonly file: File;
  readonly storageId: Id<"_storage"> | null;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Failure returned by `uploadFilesSequentially` when one file fails, preserving already-committed results. */
export class UploadFilesSequentiallyError<TResult> extends Data.TaggedError(
  "UploadFilesSequentiallyError",
)<{
  readonly operation: "uploadFilesSequentially";
  readonly partialResults: readonly TResult[];
  readonly failedFile: File;
  readonly failedIndex: number;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Union of expected failures returned by `uploadFileWithWorkflow`. */
export type UploadFileWorkflowError = UploadFileFailed | UploadStorageFailed;

/** Returns the underlying cause of a failed upload workflow step for boundary translation. */
export function uploadFailureCause(cause: unknown) {
  return cause instanceof UploadFileFailed ? cause.cause : cause;
}

function fileFailed(
  file: File,
  reason: UploadFileFailed["reason"],
  cause: unknown,
  storageId: Id<"_storage"> | null = null,
) {
  return new UploadFileFailed({
    operation: "uploadFileWithWorkflow",
    reason,
    file,
    storageId,
    message: `Could not upload ${file.name}`,
    cause,
  });
}

async function settleStep<A>(
  call: () => Promise<Result.Result<A, UploadStepFailed>>,
): Promise<Result.Result<A, UploadStepFailed>> {
  try {
    return await call();
  } catch (cause) {
    if (cause instanceof UploadStepFailed) return Result.fail(cause);

    throw cause;
  }
}

/**
 * Execute a single file upload through `prepare`, storage `POST`, and `commit`, running optional `cleanup` if `commit` rejects.
 *
 * @template TContext - Workflow-defined context passed from `prepare` to `commit` and `cleanup`.
 * @template TResult - Committed result returned to the caller.
 * @param file - Browser `File` to upload.
 * @param workflow - Lifecycle callbacks orchestrating preparation, commit, and rollback cleanup.
 * @returns The committed result from `workflow.commit`; cleanup failures are logged and do not mask the commit error.
 */
export async function uploadFileWithWorkflow<TContext, TResult>(
  file: File,
  workflow: UploadWorkflow<TContext, TResult>,
): Promise<Result.Result<TResult, UploadFileWorkflowError>> {
  const prepared = await settleStep(() => workflow.prepare(file));

  if (Result.isFailure(prepared))
    return Result.fail(fileFailed(file, "PrepareFailed", prepared.failure.cause));

  const upload = prepared.success;
  const uploaded = await postToUploadUrl(file, upload.uploadUrl);

  if (Result.isFailure(uploaded)) return Result.fail(uploaded.failure);

  const storageId = uploaded.success;

  const cleanup = async () => {
    if (!workflow.cleanup) return;

    try {
      await workflow.cleanup({ file, storageId, context: upload.context });
    } catch (cleanupCause) {
      console.error("Upload cleanup failed after commit error", {
        file: { name: file.name, size: file.size, type: file.type },
        storageId,
        context: upload.context,
        cleanupError: cleanupCause,
      });
    }
  };

  let committed: Result.Result<TResult, UploadStepFailed>;

  try {
    committed = await settleStep(() =>
      workflow.commit({ file, storageId, context: upload.context }),
    );
  } catch (defect) {
    await cleanup();

    throw defect;
  }

  if (Result.isFailure(committed)) {
    await cleanup();

    return Result.fail(fileFailed(file, "CommitFailed", committed.failure.cause, storageId));
  }

  return Result.succeed(committed.success);
}

/**
 * Upload files one at a time through `workflow`, stopping on the first failure with an `UploadFilesSequentiallyError`.
 *
 * @template TContext - Workflow-defined context shared across each file's lifecycle stages.
 * @template TResult - Committed result type per file.
 * @param files - Ordered list of files to upload sequentially.
 * @param workflow - Lifecycle callbacks invoked once per file.
 * @returns Committed results in the same order as `files`.
 */
export async function uploadFilesSequentially<TContext, TResult>(
  files: File[],
  workflow: UploadWorkflow<TContext, TResult>,
): Promise<Result.Result<readonly TResult[], UploadFilesSequentiallyError<TResult>>> {
  const results: TResult[] = [];

  for (const [failedIndex, file] of files.entries()) {
    const result = await uploadFileWithWorkflow(file, workflow);

    if (Result.isFailure(result)) {
      return Result.fail(
        new UploadFilesSequentiallyError({
          operation: "uploadFilesSequentially",
          partialResults: results,
          failedFile: file,
          failedIndex,
          message: `Could not upload ${file.name}`,
          cause: result.failure,
        }),
      );
    }

    results.push(result.success);
  }

  return Result.succeed(results);
}

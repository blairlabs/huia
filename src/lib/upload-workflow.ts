import { Data, Effect } from "effect";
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
  prepare: (file: File) => Effect.Effect<UploadPrepareResult<TContext>, UploadStepFailed>;
  commit: (args: UploadCommitArgs<TContext>) => Effect.Effect<TResult, UploadStepFailed>;
  cleanup?: (args: UploadCleanupArgs<TContext>) => Promise<void>;
};

/**
 * Runs a Convex call as a workflow step.
 *
 * @returns The call's value, or fails with `UploadStepFailed` when it rejects with a user-facing Convex error. Any other rejection is a defect.
 */
export function uploadStep<A>(
  operation: UploadStepFailed["operation"],
  call: () => Promise<A>,
): Effect.Effect<A, UploadStepFailed> {
  return Effect.tryPromise({ try: call, catch: (cause) => cause }).pipe(
    Effect.catch((cause) =>
      isUserFacingConvexError(cause)
        ? Effect.fail(new UploadStepFailed({ operation, cause }))
        : Effect.die(cause),
    ),
  );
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

/**
 * Execute a single file upload through `prepare`, storage `POST`, and `commit`, running optional `cleanup` if `commit` rejects.
 *
 * @template TContext - Workflow-defined context passed from `prepare` to `commit` and `cleanup`.
 * @template TResult - Committed result returned to the caller.
 * @param file - Browser `File` to upload.
 * @param workflow - Lifecycle callbacks orchestrating preparation, commit, and rollback cleanup.
 * @returns The committed result from `workflow.commit`, or fails with `UploadFileFailed` when `prepare` or `commit` fails, or `UploadStorageFailed` when the storage `POST` fails. Cleanup failures are logged and do not mask the commit error.
 */
export function uploadFileWithWorkflow<TContext, TResult>(
  file: File,
  workflow: UploadWorkflow<TContext, TResult>,
): Effect.Effect<TResult, UploadFileWorkflowError> {
  return Effect.gen(function* () {
    const upload = yield* workflow
      .prepare(file)
      .pipe(Effect.mapError((failure) => fileFailed(file, "PrepareFailed", failure.cause)));

    const storageId = yield* postToUploadUrl(file, upload.uploadUrl);
    const args = { file, storageId, context: upload.context };

    const cleanup = Effect.tryPromise({
      try: async () => await workflow.cleanup?.(args),
      catch: (cleanupError) => cleanupError,
    }).pipe(
      Effect.catch((cause) =>
        Effect.sync(() => {
          console.error("Upload cleanup failed after commit error", {
            file: { name: file.name, size: file.size, type: file.type },
            storageId,
            context: upload.context,
            cleanupError: cause,
          });
        }),
      ),
    );

    return yield* Effect.suspend(() => workflow.commit(args)).pipe(
      Effect.onError(() => cleanup),
      Effect.mapError((failure) => fileFailed(file, "CommitFailed", failure.cause, storageId)),
    );
  });
}

/**
 * Upload files one at a time through `workflow`, stopping on the first failure with an `UploadFilesSequentiallyError`.
 *
 * @template TContext - Workflow-defined context shared across each file's lifecycle stages.
 * @template TResult - Committed result type per file.
 * @param files - Ordered list of files to upload sequentially.
 * @param workflow - Lifecycle callbacks invoked once per file.
 * @returns Committed results in the same order as `files`, or fails with `UploadFilesSequentiallyError` carrying the results committed before the first failed file.
 */
export function uploadFilesSequentially<TContext, TResult>(
  files: File[],
  workflow: UploadWorkflow<TContext, TResult>,
): Effect.Effect<readonly TResult[], UploadFilesSequentiallyError<TResult>> {
  return Effect.gen(function* () {
    const results: TResult[] = [];

    for (const [failedIndex, file] of files.entries()) {
      const result = yield* uploadFileWithWorkflow(file, workflow).pipe(
        Effect.mapError(
          (cause) =>
            new UploadFilesSequentiallyError({
              operation: "uploadFilesSequentially",
              partialResults: results,
              failedFile: file,
              failedIndex,
              message: `Could not upload ${file.name}`,
              cause,
            }),
        ),
      );

      results.push(result);
    }

    return results;
  });
}

import type { Id } from "@/convex/_generated/dataModel";
import { postToUploadUrl } from "@/lib/upload-storage";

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

/** Three-stage upload contract (`prepare`, `commit`, and optional best-effort `cleanup` on commit failure). */
export type UploadWorkflow<TContext, TResult> = {
  prepare: (file: File) => Promise<UploadPrepareResult<TContext>>;
  commit: (args: UploadCommitArgs<TContext>) => Promise<TResult>;
  cleanup?: (args: UploadCleanupArgs<TContext>) => Promise<void>;
};

/** Error thrown by `uploadFilesSequentially` when one file fails, preserving already-committed results and failure context. */
export class UploadFilesSequentiallyError<TResult> extends Error {
  /** Results committed for files that succeeded before `failedIndex`. */
  readonly partialResults: TResult[];
  /** The `File` instance whose prepare, upload, or commit step failed. */
  readonly failedFile: File;
  /** Zero-based index of `failedFile` in the input array. */
  readonly failedIndex: number;
  /** Underlying error thrown while uploading `failedFile`. */
  readonly originalError: unknown;

  constructor({
    partialResults,
    failedFile,
    failedIndex,
    originalError,
  }: {
    partialResults: TResult[];
    failedFile: File;
    failedIndex: number;
    originalError: unknown;
  }) {
    super(`Could not upload ${failedFile.name}`);
    this.name = "UploadFilesSequentiallyError";
    this.partialResults = partialResults;
    this.failedFile = failedFile;
    this.failedIndex = failedIndex;
    this.originalError = originalError;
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
): Promise<TResult> {
  const { uploadUrl, context } = await workflow.prepare(file);
  const storageId = await postToUploadUrl(file, uploadUrl);

  try {
    return await workflow.commit({ file, storageId, context });
  } catch (err) {
    try {
      await workflow.cleanup?.({ file, storageId, context });
    } catch (cleanupError) {
      console.error("Upload cleanup failed after commit error", {
        file: { name: file.name, size: file.size, type: file.type },
        storageId,
        context,
        cleanupError,
      });
    }

    throw err;
  }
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
): Promise<TResult[]> {
  const results: TResult[] = [];

  for (const [failedIndex, file] of files.entries()) {
    try {
      results.push(await uploadFileWithWorkflow(file, workflow));
    } catch (originalError) {
      throw new UploadFilesSequentiallyError({
        partialResults: results,
        failedFile: file,
        failedIndex,
        originalError,
      });
    }
  }

  return results;
}

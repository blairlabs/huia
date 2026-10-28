import type { Id } from "@/convex/_generated/dataModel";
import { postToUploadUrl } from "@/lib/upload-storage";

export type UploadPrepareResult<TContext> = {
  uploadUrl: string;
  context: TContext;
};

export type UploadCommitArgs<TContext> = {
  file: File;
  storageId: Id<"_storage">;
  context: TContext;
};

export type UploadCleanupArgs<TContext> = UploadCommitArgs<TContext>;

export type UploadWorkflow<TContext, TResult> = {
  prepare: (file: File) => Promise<UploadPrepareResult<TContext>>;
  commit: (args: UploadCommitArgs<TContext>) => Promise<TResult>;
  cleanup?: (args: UploadCleanupArgs<TContext>) => Promise<void>;
};

export class UploadFilesSequentiallyError<TResult> extends Error {
  readonly partialResults: TResult[];
  readonly failedFile: File;
  readonly failedIndex: number;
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

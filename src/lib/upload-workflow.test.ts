import { Effect, Result } from "effect";
import { ConvexError } from "convex/values";
import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  UploadFileFailed,
  UploadFilesSequentiallyError,
  UploadStepFailed,
  uploadFileWithWorkflow,
  uploadFilesSequentially,
  uploadFailureCause,
  uploadStep,
} from "@/lib/upload-workflow";
import { runClientEffect } from "@/lib/run-client-effect";
import { UploadStorageFailed } from "@/lib/upload-storage";

function file(name: string) {
  return new File(["image"], name, { type: "image/png" });
}

function failureValue<A, E>(result: Result.Result<A, E>): E {
  if (Result.isSuccess(result)) throw new TypeError("Expected a failed Result");

  return result.failure;
}

function prepared<TContext>(context: TContext) {
  return Effect.succeed({ uploadUrl: "https://upload.example/1", context } as const);
}

function stubUploadSuccess(storageId: string) {
  const fetchMock = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify({ storageId }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ),
  );

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("uploadFileWithWorkflow returns the committed result on success", async () => {
  const upload = file("one.png");
  const fetchMock = stubUploadSuccess("storage_one");

  const commit = vi.fn<
    (args: {
      file: File;
      storageId: string;
      context: { uploadId: string };
    }) => Effect.Effect<string, UploadStepFailed>
  >(() => Effect.succeed("committed"));

  const cleanup = vi.fn<() => Promise<void>>();

  const result = await runClientEffect(
    uploadFileWithWorkflow(upload, {
      prepare: () => prepared({ uploadId: "u1" }),
      commit,
      cleanup,
    }),
  );

  expect(Result.isSuccess(result)).toBe(true);

  if (Result.isFailure(result)) throw new TypeError("Expected a successful Result");
  expect(result.success).toBe("committed");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(commit).toHaveBeenCalledWith({
    file: upload,
    storageId: "storage_one",
    context: { uploadId: "u1" },
  });
  expect(cleanup).not.toHaveBeenCalled();
});

test("a failed prepare returns UploadFileFailed with its cause", async () => {
  const cause = new Error("prepare failed");
  const commit = vi.fn<() => Effect.Effect<string, UploadStepFailed>>();

  const failure = failureValue(
    await runClientEffect(
      uploadFileWithWorkflow(file("one.png"), {
        prepare: () => Effect.fail(new UploadStepFailed({ operation: "prepare", cause })),
        commit,
      }),
    ),
  );

  expect(failure).toBeInstanceOf(UploadFileFailed);

  if (!(failure instanceof UploadFileFailed)) throw new TypeError("Expected UploadFileFailed");
  expect(failure._tag).toBe("UploadFileFailed");
  expect(failure.operation).toBe("uploadFileWithWorkflow");
  expect(failure.reason).toBe("PrepareFailed");
  expect(failure.file.name).toBe("one.png");
  expect(failure.cause).toBe(cause);
  expect(uploadFailureCause(failure)).toBe(cause);

  expect(commit).not.toHaveBeenCalled();
});

test("a rejected upload returns UploadStorageFailed without committing or cleaning up", async () => {
  const commit = vi.fn<() => Effect.Effect<string, UploadStepFailed>>();
  const cleanup = vi.fn<() => Promise<void>>();

  vi.stubGlobal("fetch", () => Promise.resolve(new Response("nope", { status: 503 })));

  const failure = failureValue(
    await runClientEffect(
      uploadFileWithWorkflow(file("one.png"), {
        prepare: () => prepared({}),
        commit,
        cleanup,
      }),
    ),
  );

  expect(failure).toBeInstanceOf(UploadStorageFailed);

  if (!(failure instanceof UploadStorageFailed))
    throw new TypeError("Expected UploadStorageFailed");
  expect(failure._tag).toBe("UploadStorageFailed");
  expect(commit).not.toHaveBeenCalled();
  expect(cleanup).not.toHaveBeenCalled();
});

test("a failed commit returns UploadFileFailed and captures cleanup failure", async () => {
  const upload = file("one.png");
  const commitCause = new Error("commit failed");
  const cleanupCause = new Error("cleanup failed");
  const cleanup = vi.fn<() => Promise<void>>(() => Promise.reject(cleanupCause));

  stubUploadSuccess("storage_one");

  const failure = failureValue(
    await runClientEffect(
      uploadFileWithWorkflow(upload, {
        prepare: () => prepared({ uploadId: "u1" }),
        commit: () =>
          Effect.fail(new UploadStepFailed({ operation: "commit", cause: commitCause })),
        cleanup,
      }),
    ),
  );

  expect(failure).toBeInstanceOf(UploadFileFailed);

  if (!(failure instanceof UploadFileFailed)) throw new TypeError("Expected UploadFileFailed");
  expect(failure.operation).toBe("uploadFileWithWorkflow");
  expect(failure.file).toBe(upload);
  expect(failure.storageId).toBe("storage_one");
  expect(failure.cause).toBe(commitCause);

  expect(cleanup).toHaveBeenCalledWith({
    file: upload,
    storageId: "storage_one",
    context: { uploadId: "u1" },
  });
});

test("uploadFilesSequentially returns partial results and failure context on the first failed file", async () => {
  const first = file("one.png");
  const second = file("two.png");
  const cause = new Error("prepare failed on second");

  const prepare = vi.fn<
    (
      upload: File,
    ) => Effect.Effect<{ uploadUrl: string; context: { name: string } }, UploadStepFailed>
  >((upload) => {
    if (upload === second)
      return Effect.fail(new UploadStepFailed({ operation: "prepare", cause }));

    return Effect.succeed({
      uploadUrl: `https://upload.example/${upload.name}`,
      context: { name: upload.name },
    });
  });

  stubUploadSuccess("storage_one");

  const failure = failureValue(
    await runClientEffect(
      uploadFilesSequentially([first, second], {
        prepare,
        commit: () => Effect.succeed("committed one"),
      }),
    ),
  );

  expect(failure).toBeInstanceOf(UploadFilesSequentiallyError);
  expect(failure._tag).toBe("UploadFilesSequentiallyError");
  expect(failure.partialResults).toEqual(["committed one"]);
  expect(failure.failedFile).toBe(second);
  expect(failure.failedIndex).toBe(1);
  expect(failure.message).toBe("Could not upload two.png");
  expect(failure.cause).toBeInstanceOf(UploadFileFailed);
  expect(uploadFailureCause(failure.cause)).toBe(cause);
});

test("a failed commit after earlier files cleans up and preserves their results", async () => {
  const first = file("one.png");
  const second = file("two.png");
  const third = file("three.png");
  const cause = new Error("commit failed on second");
  const cleanup = vi.fn<() => Promise<void>>();

  stubUploadSuccess("storage_one");

  const failure = failureValue(
    await runClientEffect(
      uploadFilesSequentially([first, second, third], {
        prepare: () => prepared({}),
        commit: ({ file: upload }) =>
          upload === second
            ? Effect.fail(new UploadStepFailed({ operation: "commit", cause }))
            : Effect.succeed(upload.name),
        cleanup,
      }),
    ),
  );

  expect(failure).toBeInstanceOf(UploadFilesSequentiallyError);
  expect(failure.partialResults).toEqual(["one.png"]);
  expect(failure.failedFile).toBe(second);
  expect(failure.failedIndex).toBe(1);
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(uploadFailureCause(failure.cause)).toBe(cause);
});

test("uploadStep translates a user-facing Convex mutation rejection", async () => {
  const cause = new ConvexError("Upload URL expired");

  const failure = failureValue(
    await runClientEffect(uploadStep("prepare", () => Promise.reject(cause))),
  );

  expect(failure).toBeInstanceOf(UploadStepFailed);

  if (!(failure instanceof UploadStepFailed)) throw new TypeError("Expected UploadStepFailed");
  expect(failure.operation).toBe("prepare");
  expect(failure.cause).toBe(cause);
});

test("an unexpected mutation rejection in commit cleans up and rejects the batch", async () => {
  const first = file("one.png");
  const second = file("two.png");
  const third = file("three.png");
  const cause = new Error("commit defect");
  const attempted: string[] = [];
  const cleanup = vi.fn<() => Promise<void>>();

  stubUploadSuccess("storage_one");

  await expect(
    runClientEffect(
      uploadFilesSequentially([first, second, third], {
        prepare: () => prepared({}),
        commit: ({ file: upload }) => {
          attempted.push(upload.name);

          return uploadStep("commit", () =>
            upload === second ? Promise.reject(cause) : Promise.resolve(upload.name),
          );
        },
        cleanup,
      }),
    ),
  ).rejects.toBe(cause);

  expect(attempted).toEqual(["one.png", "two.png"]);
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(cleanup).toHaveBeenCalledWith({
    file: second,
    storageId: "storage_one",
    context: {},
  });
});

test("a synchronous commit defect rejects after cleanup", async () => {
  const upload = file("one.png");
  const cleanup = vi.fn<() => Promise<void>>();

  stubUploadSuccess("storage_one");

  await expect(
    runClientEffect(
      uploadFileWithWorkflow(upload, {
        prepare: () => prepared({}),
        commit: () => {
          throw new Error("commit defect");
        },
        cleanup,
      }),
    ),
  ).rejects.toThrow("commit defect");

  expect(cleanup).toHaveBeenCalledTimes(1);
});

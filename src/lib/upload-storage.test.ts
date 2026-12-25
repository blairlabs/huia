import { Effect, Option, Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { runClientEffect } from "@/lib/run-client-effect";
import { UploadStorageFailed, isUploadUnreachable, postToUploadUrl } from "@/lib/upload-storage";

const post = (blob: Blob, uploadUrl: string) => runClientEffect(postToUploadUrl(blob, uploadUrl));

async function failureAnswering(fetchAnswer: () => Promise<Response>) {
  vi.stubGlobal("fetch", fetchAnswer);

  const result = await post(new Blob(["x"]), "https://upload.example/1");

  if (Result.isSuccess(result)) throw new TypeError("Expected a failed Result");
  expect(result.failure).toBeInstanceOf(UploadStorageFailed);
  expect(result.failure._tag).toBe("UploadStorageFailed");

  return result.failure;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("postToUploadUrl posts the blob and returns its storage id", async () => {
  const blob = new Blob(["image"], { type: "image/png" });

  const fetchMock = vi.fn<typeof fetch>(() =>
    Promise.resolve(Response.json({ storageId: "storage_123" })),
  );

  vi.stubGlobal("fetch", fetchMock);

  expect(await post(blob, "https://upload.example/1")).toEqual(Result.succeed("storage_123"));
  expect(fetchMock).toHaveBeenCalledWith("https://upload.example/1", {
    method: "POST",
    headers: { "Content-Type": "image/png" },
    body: blob,
    signal: expect.any(AbortSignal),
  });
});

test("a rejected upload fetch returns UploadStorageFailed with its cause, marked unreachable", async () => {
  const cause = new TypeError("network unavailable");
  const failure = await failureAnswering(() => Promise.reject(cause));

  expect(failure).toMatchObject({
    operation: "postToUploadUrl",
    reason: "NetworkFailed",
    message: "Upload failed. Try again.",
  });
  expect(failure.cause).toBe(cause);
  expect(isUploadUnreachable(failure)).toBe(true);
});

test("a rejected upload status returns UploadStorageFailed with the rejected reason, not marked unreachable", async () => {
  const failure = await failureAnswering(() =>
    Promise.resolve(new Response("too large", { status: 413 })),
  );

  expect(failure).toMatchObject({
    operation: "postToUploadUrl",
    reason: "Rejected",
    message: "Upload failed. Try again.",
  });
  expect(isUploadUnreachable(failure)).toBe(false);
});

test("an unreadable upload response returns UploadStorageFailed with the parse cause", async () => {
  const failure = await failureAnswering(() =>
    Promise.resolve(new Response("{not json", { headers: { "content-type": "application/json" } })),
  );

  expect(failure).toMatchObject({ reason: "ResponseReadFailed" });
  expect(failure.cause).toBeInstanceOf(SyntaxError);
});

test("an upload response without a storage id returns UploadStorageFailed", async () => {
  const failure = await failureAnswering(() => Promise.resolve(Response.json({ storageId: 12 })));

  expect(failure).toMatchObject({
    reason: "MissingStorageId",
    message: "Upload response did not include a storage id. Try again.",
  });
});

test("interrupting postToUploadUrl aborts the upload request", async () => {
  let uploadSignal: AbortSignal | undefined;

  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    uploadSignal = init.signal ?? undefined;

    return new Promise<Response>(() => {});
  });

  const outcome = await runClientEffect(
    Effect.timeoutOption(postToUploadUrl(new Blob(["x"]), "https://upload.example/1"), "1 millis"),
  );

  expect(outcome).toEqual(Result.succeed(Option.none()));
  expect(uploadSignal?.aborted).toBe(true);
});

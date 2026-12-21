import { Effect, Option, Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { runClientEffect } from "@/lib/run-client-effect";
import { UploadStorageFailed, isUploadUnreachable, postToUploadUrl } from "@/lib/upload-storage";

const post = (blob: Blob, uploadUrl: string) => runClientEffect(postToUploadUrl(blob, uploadUrl));

function failureValue<A, E>(result: Result.Result<A, E>): E {
  if (Result.isSuccess(result)) throw new TypeError("Expected a failed Result");

  return result.failure;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("postToUploadUrl posts the blob and returns its storage id", async () => {
  const blob = new Blob(["image"], { type: "image/png" });

  const fetchMock = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify({ storageId: "storage_123" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ),
  );

  vi.stubGlobal("fetch", fetchMock);

  const result = await post(blob, "https://upload.example/1");

  expect(Result.isSuccess(result)).toBe(true);

  if (Result.isFailure(result)) throw new TypeError("Expected a successful Result");
  expect(result.success).toBe("storage_123");
  expect(fetchMock).toHaveBeenCalledWith("https://upload.example/1", {
    method: "POST",
    headers: { "Content-Type": "image/png" },
    body: blob,
    signal: expect.any(AbortSignal),
  });
});

test("a rejected upload fetch returns UploadStorageFailed with its cause", async () => {
  const cause = new TypeError("network unavailable");

  vi.stubGlobal("fetch", () => Promise.reject(cause));

  const failure = failureValue(await post(new Blob(["x"]), "https://upload.example/1"));

  expect(failure).toBeInstanceOf(UploadStorageFailed);

  if (!(failure instanceof UploadStorageFailed))
    throw new TypeError("Expected UploadStorageFailed");
  expect(failure._tag).toBe("UploadStorageFailed");
  expect(failure.operation).toBe("postToUploadUrl");
  expect(failure.reason).toBe("NetworkFailed");
  expect(failure.cause).toBe(cause);
  expect(failure.message).toBe("Upload failed. Try again.");
});

test("a rejected upload status returns UploadStorageFailed with the rejected reason", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(new Response("too large", { status: 413 })));

  const failure = failureValue(await post(new Blob(["x"]), "https://upload.example/1"));

  expect(failure).toBeInstanceOf(UploadStorageFailed);

  if (!(failure instanceof UploadStorageFailed))
    throw new TypeError("Expected UploadStorageFailed");
  expect(failure._tag).toBe("UploadStorageFailed");
  expect(failure.operation).toBe("postToUploadUrl");
  expect(failure.reason).toBe("Rejected");
  expect(failure.message).toBe("Upload failed. Try again.");
});

test("an unreadable upload response returns UploadStorageFailed with the parse cause", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response("{not json", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ),
  );

  const failure = failureValue(await post(new Blob(["x"]), "https://upload.example/1"));

  expect(failure).toBeInstanceOf(UploadStorageFailed);

  if (!(failure instanceof UploadStorageFailed))
    throw new TypeError("Expected UploadStorageFailed");
  expect(failure._tag).toBe("UploadStorageFailed");
  expect(failure.reason).toBe("ResponseReadFailed");
  expect(failure.cause).toBeInstanceOf(SyntaxError);
});

test("an upload response whose body stream fails returns ResponseReadFailed", async () => {
  const cause = new TypeError("body stream failed");

  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(cause);
          },
        }),
        { status: 200 },
      ),
    ),
  );

  const failure = failureValue(await post(new Blob(["x"]), "https://upload.example/1"));

  expect(failure).toBeInstanceOf(UploadStorageFailed);

  if (!(failure instanceof UploadStorageFailed))
    throw new TypeError("Expected UploadStorageFailed");
  expect(failure.reason).toBe("ResponseReadFailed");
  expect(failure.cause).toBe(cause);
});

test("an upload response without a storage id returns UploadStorageFailed", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      new Response(JSON.stringify({ storageId: 12 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ),
  );

  const failure = failureValue(await post(new Blob(["x"]), "https://upload.example/1"));

  expect(failure).toBeInstanceOf(UploadStorageFailed);

  if (!(failure instanceof UploadStorageFailed))
    throw new TypeError("Expected UploadStorageFailed");
  expect(failure._tag).toBe("UploadStorageFailed");
  expect(failure.reason).toBe("MissingStorageId");
  expect(failure.message).toBe("Upload response did not include a storage id. Try again.");
});

test("isUploadUnreachable marks an upload that never reached storage, not one storage rejected", async () => {
  const blob = new Blob(["image"], { type: "image/png" });

  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  const unreachable = failureValue(await post(blob, "https://upload.example/1"));

  vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 500 })));
  const rejected = failureValue(await post(blob, "https://upload.example/1"));

  expect(isUploadUnreachable(unreachable)).toBe(true);
  expect(isUploadUnreachable(rejected)).toBe(false);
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

import { Result } from "effect";
import { ConvexError } from "convex/values";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { EVENT_IMAGE_UPLOAD_FAILED } from "@/features/events/event-image-cleanup";
import { eventImageUploadFailure, uploadEventImage } from "@/features/events/event-image-upload";
import type { EventImageUploadCalls } from "@/features/events/event-image-upload";
import { CONNECTION_FAILED_MESSAGE } from "@/lib/connection";
import { asStorageId } from "@/lib/ids";
import { asId } from "@/shared/ids";
import { runClientEffect } from "@/lib/run-client-effect";

const eventId = asId<"events">("event_1");
const uploadId = asId<"eventImageUploads">("upload_1");
const storageId = asStorageId("storage_1");

function imageFile() {
  return new File(["image"], "poster.png", { type: "image/png" });
}

function fakeCalls(overrides: Partial<EventImageUploadCalls> = {}) {
  return {
    generateUploadUrl: vi.fn<EventImageUploadCalls["generateUploadUrl"]>(() =>
      Promise.resolve({ uploadId, uploadUrls: ["https://upload.example/1"] }),
    ),
    registerImageStorage: vi.fn<EventImageUploadCalls["registerImageStorage"]>(() =>
      Promise.resolve(null),
    ),
    setImage: vi.fn<EventImageUploadCalls["setImage"]>(() => Promise.resolve(null)),
    cleanupImageUpload: vi.fn<EventImageUploadCalls["cleanupImageUpload"]>(() =>
      Promise.resolve(null),
    ),
    ...overrides,
  };
}

function stubStorage(response: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(response));
}

function storedResponse() {
  return Promise.resolve(Response.json({ storageId }));
}

async function failedUpload(calls: EventImageUploadCalls) {
  const result = await runClientEffect(uploadEventImage(calls, eventId, imageFile()));

  if (Result.isSuccess(result)) throw new TypeError("Expected the upload to fail");

  return result.failure;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("stores, registers and sets the image without cleaning up", async () => {
  stubStorage(storedResponse);
  const calls = fakeCalls();

  const result = await runClientEffect(uploadEventImage(calls, eventId, imageFile()));

  expect(Result.isSuccess(result)).toBe(true);
  expect(calls.generateUploadUrl).toHaveBeenCalledWith({ eventId, widths: null });
  expect(calls.registerImageStorage).toHaveBeenCalledWith({ eventId, uploadId, storageId });
  expect(calls.setImage).toHaveBeenCalledWith({ eventId, uploadId });
  expect(calls.cleanupImageUpload).not.toHaveBeenCalled();
});

test("a refused upload URL fails without anything to clean up", async () => {
  const calls = fakeCalls({
    generateUploadUrl: () => Promise.reject(new ConvexError("Event not found")),
  });

  const failure = await failedUpload(calls);

  expect(failure._tag).toBe("EventImageStepRefused");
  expect(eventImageUploadFailure(failure).message).toBe("Event not found");
  expect(calls.cleanupImageUpload).not.toHaveBeenCalled();
});

test("a refused registration cleans up before failing with the Convex message", async () => {
  stubStorage(storedResponse);

  const calls = fakeCalls({
    registerImageStorage: () => Promise.reject(new ConvexError("Upload expired")),
  });

  const failure = await failedUpload(calls);

  expect(calls.cleanupImageUpload).toHaveBeenCalledWith({ eventId, uploadId });
  expect(calls.setImage).not.toHaveBeenCalled();
  expect(eventImageUploadFailure(failure)).toMatchObject({ ok: false, message: "Upload expired" });
});

test("a storage rejection cleans up and keeps the failure for reporting", async () => {
  stubStorage(() => Promise.resolve(new Response(null, { status: 500 })));
  const calls = fakeCalls();

  const failure = await failedUpload(calls);

  expect(calls.cleanupImageUpload).toHaveBeenCalledOnce();
  expect(eventImageUploadFailure(failure)).toEqual({
    ok: false,
    message: EVENT_IMAGE_UPLOAD_FAILED,
    cause: failure,
  });
});

test("an unreachable storage fails at once while cleanup runs on", async () => {
  stubStorage(() => Promise.reject(new TypeError("Failed to fetch")));
  const { promise: cleanupPending, resolve: finishCleanup } = Promise.withResolvers<null>();

  const calls = fakeCalls({
    cleanupImageUpload: vi.fn<EventImageUploadCalls["cleanupImageUpload"]>(() => cleanupPending),
  });

  const failure = await failedUpload(calls);

  expect(eventImageUploadFailure(failure)).toEqual({
    ok: false,
    message: CONNECTION_FAILED_MESSAGE,
  });
  await vi.waitFor(() => {
    expect(calls.cleanupImageUpload).toHaveBeenCalledWith({ eventId, uploadId });
  });
  finishCleanup(null);
});

test("an unexpected rejection while setting the image cleans up and rejects", async () => {
  stubStorage(storedResponse);
  const defect = new Error("Server error");
  const calls = fakeCalls({ setImage: () => Promise.reject(defect) });

  await expect(runClientEffect(uploadEventImage(calls, eventId, imageFile()))).rejects.toBe(defect);
  expect(calls.cleanupImageUpload).toHaveBeenCalledOnce();
});

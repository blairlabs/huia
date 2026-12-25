import { Result } from "effect";
import type { Effect } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  ImageResizeFailed,
  RESIZE_IMAGE_MAX_BYTES,
  imageResizeFailureMessage,
  isAnimatedEventImage,
  resizeEventImage,
  resizeImage,
} from "@/lib/resize-image";
import { runClientEffect } from "@/lib/run-client-effect";
import { EVENT_IMAGE_MAX_BYTES } from "@/shared/limits";

const ANIMATED_WEBP =
  "UklGRsAAAABXRUJQVlA4WAoAAAACAAAABwAABwAAQU5JTQYAAAD/////AABBTk1GSAAAAAAAAAAAAAcAAAcAADwAAAJWUDggMAAAANABAJ0BKggACAACADQloAJ0ugH4AAOwAP7wxAv/ILlhdcjX/yA/5Af8gP/48gAAAEFOTUZEAAAAAAAAAAAABwAABwAAPAAAAFZQOCAsAAAAlAEAnQEqCAAIAAAANCWgAnS6AAOYAP75k2//kB//kB//kB//ID/iF3sgMAA=";

const ANIMATED_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAAIAAAACAAAAAAAAAAAAAMAMgAAovZdKgAAABRJREFUeJxj/MvAyIANsGAVHbQSANHwARyOMgPeAAAAGmZjVEwAAAABAAAACAAAAAgAAAAAAAAAAAADADIAADmFt/4AAAAYZmRBVAAAAAJ4nGNkZPjLgA2wYBUdtBIAz/gBHBz3JukAAAAASUVORK5CYII=";

const STILL_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/nVYAAAAASUVORK5CYII=";

function imageFile(encoded: string, type: string) {
  return new File([Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0))], "test-image", {
    type,
  });
}

function successValue<A, E>(result: Result.Result<A, E>): A {
  if (Result.isFailure(result)) throw new TypeError("Expected a successful Result");

  return result.success;
}

async function failureOf<A>(program: Effect.Effect<A, ImageResizeFailed>) {
  const result = await runClientEffect(program);

  if (Result.isSuccess(result)) throw new TypeError("Expected a failed Result");
  expect(result.failure).toBeInstanceOf(ImageResizeFailed);
  expect(result.failure._tag).toBe("ImageResizeFailed");

  return result.failure;
}

/** Expects `failure` to show the person `message`, which differs from its diagnostic message. */
function expectUploaderMessage(failure: ImageResizeFailed, message: string) {
  if (failure.reason === "Canvas") throw new TypeError("Canvas failures are defects");

  const shown = imageResizeFailureMessage(failure.operation, failure.reason);

  expect(shown).toBe(message);
  expect(failure.message).not.toBe(shown);
}

/** Stubs a decodable 10×10 bitmap and a canvas whose context and encoder come from `canvas`. */
function stubCanvas(canvas: { drawImage: () => void; convertToBlob?: () => Promise<Blob> }) {
  const close = vi.fn<() => void>();

  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        return { drawImage: canvas.drawImage };
      }

      convertToBlob() {
        return canvas.convertToBlob?.() ?? Promise.reject(new Error("not stubbed"));
      }
    },
  );
  vi.stubGlobal("createImageBitmap", () => Promise.resolve({ width: 10, height: 10, close }));

  return close;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test.each([
  { bytes: ANIMATED_WEBP, type: "image/webp" },
  { bytes: ANIMATED_PNG, type: "image/png" },
])("an animated $type is uploaded unchanged rather than flattened", async ({ bytes, type }) => {
  const file = imageFile(bytes, type);

  expect(successValue(await runClientEffect(isAnimatedEventImage(file)))).toBe(true);
  expect(successValue(await runClientEffect(resizeEventImage(file)))).toEqual({
    kind: "original",
    file,
  });
});

test("a still PNG is eligible for responsive encoding", async () => {
  expect(
    successValue(await runClientEffect(isAnimatedEventImage(imageFile(STILL_PNG, "image/png")))),
  ).toBe(false);
});

test("resizeImage returns ImageResizeFailed when a file exceeds RESIZE_IMAGE_MAX_BYTES", async () => {
  const oversized = new File([new Uint8Array(RESIZE_IMAGE_MAX_BYTES + 1)], "huge.png", {
    type: "image/png",
  });

  const failure = await failureOf(resizeImage(oversized));

  expect(failure).toMatchObject({ reason: "TooLarge", operation: "resizeImage" });
  expectUploaderMessage(failure, "Image must be under 5 MB. Use a smaller image.");
});

test("resizeEventImage returns ImageResizeFailed when a file exceeds EVENT_IMAGE_MAX_BYTES", async () => {
  const oversized = new File([new Uint8Array(EVENT_IMAGE_MAX_BYTES + 1)], "huge.png", {
    type: "image/png",
  });

  const failure = await failureOf(resizeEventImage(oversized));

  expect(failure).toMatchObject({ reason: "TooLarge", operation: "resizeEventImage" });
  expectUploaderMessage(failure, "Image must be under 4 MB. Use a smaller image.");
});

test("a decode failure preserves the DOMException cause", async () => {
  const cause = new DOMException("cannot decode image", "EncodingError");

  vi.stubGlobal("createImageBitmap", () => Promise.reject(cause));

  const failure = await failureOf(resizeImage(imageFile(STILL_PNG, "image/png")));

  expect(failure).toMatchObject({ operation: "resizeImage", reason: "Unreadable" });
  expect(failure.cause).toBe(cause);
  expectUploaderMessage(failure, "This image could not be read. Use another image.");
});

test("a file read failure while detecting animation returns ImageResizeFailed", async () => {
  const cause = new DOMException("cannot read file", "NotReadableError");

  vi.spyOn(Blob.prototype, "arrayBuffer").mockRejectedValueOnce(cause);

  const failure = await failureOf(isAnimatedEventImage(imageFile(STILL_PNG, "image/png")));

  expect(failure).toMatchObject({ operation: "isAnimatedEventImage", reason: "ReadFailed" });
  expect(failure.cause).toBe(cause);
});

test("a canvas draw defect rejects resizeImage and closes the bitmap", async () => {
  const close = stubCanvas({
    drawImage() {
      throw new Error("draw failed");
    },
  });

  await expect(runClientEffect(resizeImage(imageFile(STILL_PNG, "image/png")))).rejects.toThrow(
    "draw failed",
  );
  expect(close).toHaveBeenCalledTimes(1);
});

test("a canvas conversion failure returns ImageResizeFailed and closes the bitmap", async () => {
  const cause = new DOMException("conversion failed", "InvalidStateError");

  const close = stubCanvas({
    drawImage: () => undefined,
    convertToBlob: () => Promise.reject(cause),
  });

  const failure = await failureOf(resizeEventImage(imageFile(STILL_PNG, "image/png")));

  expect(close).toHaveBeenCalledTimes(1);
  expect(failure).toMatchObject({ operation: "resizeEventImage", reason: "Encode" });
  expect(failure.cause).toBe(cause);
  expectUploaderMessage(failure, "This image could not be saved as WebP. Use another image.");
});

test("a browser without createImageBitmap rejects resizeImage instead of calling the image unreadable", async () => {
  vi.stubGlobal("createImageBitmap", undefined);

  await expect(
    runClientEffect(resizeImage(imageFile(STILL_PNG, "image/png"))),
  ).rejects.toBeInstanceOf(TypeError);
});

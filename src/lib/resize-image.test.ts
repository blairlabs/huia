import { Result } from "effect";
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

function failureValue<A, E>(result: Result.Result<A, E>): E {
  if (Result.isSuccess(result)) throw new TypeError("Expected a failed Result");

  return result.failure;
}

function uploaderMessage(failure: ImageResizeFailed): string {
  if (failure.reason === "Canvas") throw new TypeError("Canvas failures are defects");

  return imageResizeFailureMessage(failure.operation, failure.reason);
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

  const failure = failureValue(await runClientEffect(resizeImage(oversized)));

  expect(failure).toBeInstanceOf(ImageResizeFailed);
  expect(failure._tag).toBe("ImageResizeFailed");

  if (!(failure instanceof ImageResizeFailed)) throw new TypeError("Expected ImageResizeFailed");

  expect(failure.reason).toBe("TooLarge");
  expect(failure.operation).toBe("resizeImage");
  expect(uploaderMessage(failure)).toBe("Image must be under 5 MB. Use a smaller image.");
  expect(failure.message).not.toBe(uploaderMessage(failure));
});

test("resizeEventImage returns ImageResizeFailed when a file exceeds EVENT_IMAGE_MAX_BYTES", async () => {
  const oversized = new File([new Uint8Array(EVENT_IMAGE_MAX_BYTES + 1)], "huge.png", {
    type: "image/png",
  });

  const failure = failureValue(await runClientEffect(resizeEventImage(oversized)));

  expect(failure).toBeInstanceOf(ImageResizeFailed);

  if (!(failure instanceof ImageResizeFailed)) throw new TypeError("Expected ImageResizeFailed");

  expect(failure.reason).toBe("TooLarge");
  expect(failure.operation).toBe("resizeEventImage");
  expect(uploaderMessage(failure)).toBe("Image must be under 4 MB. Use a smaller image.");
  expect(failure.message).not.toBe(uploaderMessage(failure));
});

test("a decode failure preserves the DOMException cause", async () => {
  const cause = new DOMException("cannot decode image", "EncodingError");

  vi.stubGlobal("createImageBitmap", () => Promise.reject(cause));

  const failure = failureValue(
    await runClientEffect(resizeImage(imageFile(STILL_PNG, "image/png"))),
  );

  expect(failure).toBeInstanceOf(ImageResizeFailed);

  if (!(failure instanceof ImageResizeFailed)) throw new TypeError("Expected ImageResizeFailed");

  expect(failure.operation).toBe("resizeImage");
  expect(failure.reason).toBe("Unreadable");
  expect(failure.cause).toBe(cause);
  expect(uploaderMessage(failure)).toBe("This image could not be read. Use another image.");
  expect(failure.message).not.toBe(uploaderMessage(failure));
});

test("a file read failure while detecting animation returns ImageResizeFailed", async () => {
  const cause = new DOMException("cannot read file", "NotReadableError");

  vi.spyOn(Blob.prototype, "arrayBuffer").mockRejectedValueOnce(cause);

  const failure = failureValue(
    await runClientEffect(isAnimatedEventImage(imageFile(STILL_PNG, "image/png"))),
  );

  expect(failure).toBeInstanceOf(ImageResizeFailed);

  if (!(failure instanceof ImageResizeFailed)) throw new TypeError("Expected ImageResizeFailed");

  expect(failure.operation).toBe("isAnimatedEventImage");
  expect(failure.reason).toBe("ReadFailed");
  expect(failure.cause).toBe(cause);
});

test("a canvas draw defect rejects resizeImage and closes the bitmap", async () => {
  const close = vi.fn<() => void>();
  const bitmap = { width: 10, height: 10, close };

  class FakeOffscreenCanvas {
    readonly width: number;
    readonly height: number;

    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
    }

    getContext() {
      return {
        drawImage() {
          throw new Error("draw failed");
        },
      };
    }
  }

  vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);
  vi.stubGlobal("createImageBitmap", () => Promise.resolve(bitmap));

  await expect(runClientEffect(resizeImage(imageFile(STILL_PNG, "image/png")))).rejects.toThrow(
    "draw failed",
  );
  expect(close).toHaveBeenCalledTimes(1);
});

test("a canvas conversion failure returns ImageResizeFailed and closes the bitmap", async () => {
  const cause = new DOMException("conversion failed", "InvalidStateError");
  const close = vi.fn<() => void>();
  const bitmap = { width: 10, height: 10, close };

  class FakeOffscreenCanvas {
    readonly width: number;
    readonly height: number;

    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
    }

    getContext() {
      return { drawImage: vi.fn<() => void>() };
    }

    convertToBlob() {
      return Promise.reject(cause);
    }
  }

  vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);
  vi.stubGlobal("createImageBitmap", () => Promise.resolve(bitmap));

  const failure = failureValue(
    await runClientEffect(resizeEventImage(imageFile(STILL_PNG, "image/png"))),
  );

  expect(failure).toBeInstanceOf(ImageResizeFailed);
  expect(close).toHaveBeenCalledTimes(1);

  if (!(failure instanceof ImageResizeFailed)) throw new TypeError("Expected ImageResizeFailed");

  expect(failure.operation).toBe("resizeEventImage");
  expect(failure.reason).toBe("Encode");
  expect(failure.cause).toBe(cause);
  expect(uploaderMessage(failure)).toBe(
    "This image could not be saved as WebP. Use another image.",
  );
  expect(failure.message).not.toBe(uploaderMessage(failure));
});

test("a browser without createImageBitmap rejects resizeImage instead of calling the image unreadable", async () => {
  vi.stubGlobal("createImageBitmap", undefined);

  await expect(
    runClientEffect(resizeImage(imageFile(STILL_PNG, "image/png"))),
  ).rejects.toBeInstanceOf(TypeError);
});

import { expect, test } from "vite-plus/test";
import {
  RESIZE_IMAGE_MAX_BYTES,
  isAnimatedEventImage,
  resizeEventImage,
  resizeImage,
} from "@/lib/resize-image";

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

test.each([
  { bytes: ANIMATED_WEBP, type: "image/webp" },
  { bytes: ANIMATED_PNG, type: "image/png" },
])("an animated $type is uploaded unchanged rather than flattened", async ({ bytes, type }) => {
  const file = imageFile(bytes, type);

  expect(await isAnimatedEventImage(file)).toBe(true);
  expect(await resizeEventImage(file)).toEqual({ kind: "original", file });
});

test("a still PNG is eligible for responsive encoding", async () => {
  expect(await isAnimatedEventImage(imageFile(STILL_PNG, "image/png"))).toBe(false);
});

test("resizeImage rejects files larger than RESIZE_IMAGE_MAX_BYTES", async () => {
  const oversized = new File([new Uint8Array(RESIZE_IMAGE_MAX_BYTES + 1)], "huge.png", {
    type: "image/png",
  });

  await expect(resizeImage(oversized)).rejects.toThrow("Image must be under 5 MB");
});

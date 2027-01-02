import { Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { createVideoFrameReader } from "@/features/check-in/qr-frame-reader";

afterEach(() => vi.unstubAllGlobals());

function frame() {
  return new VideoFrame(new Uint8Array(4), {
    format: "RGBA",
    codedWidth: 1,
    codedHeight: 1,
    timestamp: 0,
  });
}

test.for(["does nothing", "throws"])(
  "a transferred frame is closed even when the canvas draw %s",
  (failure) => {
    const close = vi.fn<() => void>();
    let shouldDraw = true;
    let alpha = 0;

    vi.stubGlobal(
      "VideoFrame",
      class {
        displayWidth = 1;
        displayHeight = 1;
        close = close;
      },
    );
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        getContext = () => ({
          clearRect: () => {
            alpha = 0;
          },
          drawImage: () => {
            if (shouldDraw) alpha = 255;
            else if (failure === "throws")
              throw new DOMException("Invalid frame", "InvalidStateError");
          },
          getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, alpha]) }),
        });
      },
    );

    const read = createVideoFrameReader();

    expect(Result.isSuccess(read(frame()))).toBe(true);
    expect(close).toHaveBeenCalledOnce();
    shouldDraw = false;
    expect(Result.getOrThrow(Result.flip(read(frame()))).reason).toBe("WorkerUnreadableFrame");
    expect(close).toHaveBeenCalledTimes(2);
  },
);

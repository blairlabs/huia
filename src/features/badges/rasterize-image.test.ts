import { afterEach, expect, it, vi } from "@effect/vitest";
import { Cause, Effect, Exit, Result } from "effect";
import { rasterizeToPng } from "@/features/badges/rasterize-image";

afterEach(() => {
  vi.unstubAllGlobals();
});

function failureOf<A, E>(result: Result.Result<A, E>): E {
  return Result.match(result, {
    onSuccess: () => {
      throw new Error("Expected failure");
    },
    onFailure: (failure) => failure,
  });
}

type FakeImage = {
  crossOrigin: string | null;
  naturalWidth: number;
  naturalHeight: number;
  src: string;
  addEventListener: (type: "load" | "error", listener: (event: Event) => void) => void;
};

function fakeImage(outcomeFor: (url: string) => "load" | "error"): FakeImage {
  const listeners: Partial<Record<"load" | "error", (event: Event) => void>> = {};

  const image = {
    crossOrigin: null,
    naturalWidth: 120,
    naturalHeight: 80,
    get src() {
      return "";
    },
    set src(value: string) {
      const outcome = outcomeFor(value);

      queueMicrotask(() => listeners[outcome]?.(new Event(outcome)));
    },
    addEventListener(type: "load" | "error", listener: (event: Event) => void) {
      listeners[type] = listener;
    },
  };

  return image;
}

function fakeCanvas(
  context: { drawImage(image: FakeImage, dx: number, dy: number): void } | null,
  toDataUrl = () => "data:image/png;base64,abc",
) {
  return {
    width: 0,
    height: 0,
    getContext: () => context,
    toDataURL: () => toDataUrl(),
  };
}

function stubBrowser(createImage: () => object, createCanvas: () => object) {
  vi.stubGlobal("Image", function ImageStub() {
    return createImage();
  });
  vi.stubGlobal("document", { createElement: () => createCanvas() });
}

it.effect("rasterizes a logo once and caches the successful result", () =>
  Effect.gen(function* () {
    let created = 0;
    stubBrowser(
      () => {
        created += 1;

        return fakeImage(() => "load");
      },
      () => fakeCanvas({ drawImage: () => {} }),
    );
    const first = yield* Effect.result(rasterizeToPng("https://example.org/success.png"));
    const second = yield* Effect.result(rasterizeToPng("https://example.org/success.png"));

    expect(Result.isSuccess(first)).toBe(true);
    expect(first).toEqual(second);
    expect(created).toBe(1);
    expect(Result.getOrThrow(first)).toEqual({
      src: "data:image/png;base64,abc",
      widthPx: 120,
      heightPx: 80,
    });
  }),
);

it.effect("an image load failure returns a typed error without erasing the event cause", () =>
  Effect.gen(function* () {
    stubBrowser(
      () => fakeImage(() => "error"),
      () => fakeCanvas({ drawImage: () => {} }),
    );
    const result = yield* Effect.result(rasterizeToPng("https://example.org/missing.png"));
    const failure = failureOf(result);

    expect(failure._tag).toBe("ImageRasterizationError");
    expect(failure).toMatchObject({
      operation: "rasterizeToPng",
      reason: "ImageUnreachable",
      url: "https://example.org/missing.png",
    });
    expect(failure.cause).toBeInstanceOf(Event);
  }),
);

it.effect("a missing canvas context returns a typed canvas-unavailable error", () =>
  Effect.gen(function* () {
    stubBrowser(
      () => fakeImage(() => "load"),
      () => fakeCanvas(null),
    );
    const result = yield* Effect.result(rasterizeToPng("https://example.org/no-canvas.png"));
    const failure = failureOf(result);

    expect(failure).toMatchObject({
      operation: "rasterizeToPng",
      reason: "CanvasUnavailable",
      url: "https://example.org/no-canvas.png",
    });
  }),
);

it.effect("a canvas draw failure returns a typed error keeping the underlying cause", () =>
  Effect.gen(function* () {
    const cause = new Error("tainted canvas");
    stubBrowser(
      () => fakeImage(() => "load"),
      () =>
        fakeCanvas({
          drawImage: () => {
            throw cause;
          },
        }),
    );
    const result = yield* Effect.result(rasterizeToPng("https://example.org/draw.png"));
    const failure = failureOf(result);

    expect(failure).toMatchObject({
      operation: "rasterizeToPng",
      reason: "CanvasFailed",
      url: "https://example.org/draw.png",
      cause,
    });
  }),
);

it.effect("failed loads are evicted so the next call retries", () =>
  Effect.gen(function* () {
    let attempt = 0;
    stubBrowser(
      () => {
        attempt += 1;

        return fakeImage(() => (attempt === 1 ? "error" : "load"));
      },
      () => fakeCanvas({ drawImage: () => {} }),
    );
    const first = yield* Effect.result(rasterizeToPng("https://example.org/retry.png"));
    const second = yield* Effect.result(rasterizeToPng("https://example.org/retry.png"));

    expect(Result.isFailure(first)).toBe(true);
    expect(Result.isSuccess(second)).toBe(true);
    expect(attempt).toBe(2);
  }),
);

it.effect("a canvas setup defect after an asynchronous image load rejects and allows a retry", () =>
  Effect.gen(function* () {
    const defect = new Error("canvas factory exploded");
    const url = "https://example.org/async-defect.png";
    let attempts = 0;

    stubBrowser(
      () => fakeImage(() => "load"),
      () => {
        attempts += 1;

        if (attempts === 1) throw defect;

        return fakeCanvas({ drawImage: () => {} });
      },
    );

    const exit = yield* Effect.exit(rasterizeToPng(url));

    expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(defect);
    expect(Result.isSuccess(yield* Effect.result(rasterizeToPng(url)))).toBe(true);
  }),
);

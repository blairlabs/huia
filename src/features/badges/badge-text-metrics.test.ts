import { Effect, Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { BadgeFontError, createBadgeFontLoader } from "@/features/badges/badge-text-metrics";
import type { BadgeTextRequest } from "@/features/badges/badge-text-metrics";

const SRC = "https://example.org/font.woff";

afterEach(() => {
  vi.unstubAllGlobals();
});

function requests(): BadgeTextRequest[] {
  return [{ fontFamily: "Geist", fontWeight: 400, texts: ["Ana"] }];
}

function failureOf<A, E>(result: Result.Result<A, E>): E {
  return Result.match(result, {
    onSuccess: () => {
      throw new Error("Expected failure");
    },
    onFailure: (failure) => failure,
  });
}

function run<A, E>(program: Effect.Effect<A, E>) {
  return Effect.runPromise(Effect.result(program));
}

function defaultFetchLoader() {
  return createBadgeFontLoader(undefined, () =>
    Promise.resolve({
      create: () => {
        throw new Error("fontkit should not parse missing bytes");
      },
    }),
  );
}

test("fetch network failures return a typed network error with the cause", async () => {
  const cause = new Error("offline");
  vi.stubGlobal("fetch", () => Promise.reject(cause));
  const loadMeasurer = defaultFetchLoader();
  const result = await run(loadMeasurer(requests()));
  const failure = failureOf(result);

  expect(failure).toBeInstanceOf(BadgeFontError);
  expect(failure._tag).toBe("BadgeFontError");
  expect(failure).toMatchObject({
    operation: "fetchFontBytes",
    reason: "Network",
    src: expect.stringContaining("geist"),
    cause,
  });
});

test("non-OK font responses return a typed http-status error", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve({
      ok: false,
      status: 404,
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
    }),
  );
  const loadMeasurer = defaultFetchLoader();
  const result = await run(loadMeasurer(requests()));
  const failure = failureOf(result);

  expect(failure).toBeInstanceOf(BadgeFontError);
  expect(failure).toMatchObject({
    operation: "fetchFontBytes",
    reason: "HttpStatus",
    src: expect.stringContaining("geist"),
  });
});

test("font body read failures return a typed read-body error with the cause", async () => {
  const cause = new Error("stream closed");
  vi.stubGlobal("fetch", () =>
    Promise.resolve({
      ok: true,
      status: 200,
      arrayBuffer: () => Promise.reject(cause),
    }),
  );
  const loadMeasurer = defaultFetchLoader();
  const result = await run(loadMeasurer(requests()));
  const failure = failureOf(result);

  expect(failure).toBeInstanceOf(BadgeFontError);
  expect(failure).toMatchObject({
    operation: "fetchFontBytes",
    reason: "Network",
    src: expect.stringContaining("geist"),
    cause,
  });
});

test("fontkit import failures return a typed load-fontkit error", async () => {
  const cause = new Error("chunk load failed");

  const loadMeasurer = createBadgeFontLoader(
    () => Effect.succeed(new Uint8Array([1])),
    () => Promise.reject(cause),
  );

  const result = await run(loadMeasurer(requests()));
  const failure = failureOf(result);

  expect(failure).toBeInstanceOf(BadgeFontError);
  expect(failure).toMatchObject({
    operation: "loadFont",
    reason: "FontUnavailable",
    cause,
  });
  expect(failure.src).toContain("geist");
});

test("fontkit parse failures return a typed invalid-font error with the cause", async () => {
  const cause = new Error("bad sfnt header");

  const loadMeasurer = createBadgeFontLoader(
    () => Effect.succeed(new Uint8Array([1, 2, 3])),
    () =>
      Promise.resolve({
        create: () => {
          throw cause;
        },
      }),
  );

  const result = await run(loadMeasurer(requests()));
  const failure = failureOf(result);

  expect(failure).toBeInstanceOf(BadgeFontError);
  expect(failure).toMatchObject({
    operation: "loadFont",
    reason: "FontUnavailable",
    cause,
  });
  expect(failure.src).toContain("geist");
});

test("typed font byte failures propagate unchanged from the loader", async () => {
  const failure = new BadgeFontError({
    operation: "fetchFontBytes",
    reason: "HttpStatus",
    src: SRC,
  });

  const loadMeasurer = createBadgeFontLoader(
    () => Effect.fail(failure),
    () =>
      Promise.resolve({
        create: () => {
          throw new Error("should not create a font");
        },
      }),
  );

  const result = await run(loadMeasurer(requests()));

  expect(failureOf(result)).toBe(failure);
});

test("unexpected defects from a font byte loader reject instead of becoming typed failures", async () => {
  const defect = new Error("byte loader bug");
  const loadMeasurer = createBadgeFontLoader(() => Effect.die(defect));

  await expect(Effect.runPromise(loadMeasurer(requests()))).rejects.toBe(defect);
});

test("a typed font failure settles the loader without waiting for sibling font loads", async () => {
  const failure = new BadgeFontError({
    operation: "fetchFontBytes",
    reason: "HttpStatus",
    src: SRC,
  });

  let call = 0;

  const loadMeasurer = createBadgeFontLoader(() => {
    call += 1;

    return call === 1 ? Effect.fail(failure) : Effect.never;
  });

  const pending = Symbol("pending");

  const settled = await Promise.race([
    run(loadMeasurer(requests())),
    new Promise<typeof pending>((resolve) => {
      setTimeout(() => resolve(pending), 50);
    }),
  ]);

  expect(settled).toStrictEqual(Result.fail(failure));
});

import { afterEach, expect, it, vi } from "@effect/vitest";
import { Cause, Effect } from "effect";
import { BadgeFontError, createBadgeFontLoader } from "@/features/badges/badge-text-metrics";
import type { BadgeTextRequest } from "@/features/badges/badge-text-metrics";

const SRC = "https://example.org/font.woff";

afterEach(() => {
  vi.unstubAllGlobals();
});

function requests(): BadgeTextRequest[] {
  return [{ fontFamily: "Geist", fontWeight: 400, texts: ["Ana"] }];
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

it.effect("fetch network failures return a typed network error with the cause", () =>
  Effect.gen(function* () {
    const cause = new Error("offline");
    vi.stubGlobal("fetch", () => Promise.reject(cause));
    const loadMeasurer = defaultFetchLoader();
    const failure = yield* Effect.flip(loadMeasurer(requests()));

    expect(failure).toBeInstanceOf(BadgeFontError);
    expect(failure._tag).toBe("BadgeFontError");
    expect(failure).toMatchObject({
      operation: "fetchFontBytes",
      reason: "Network",
      src: expect.stringContaining("geist"),
      cause,
    });
  }),
);

it.effect("non-OK font responses return a typed http-status error", () =>
  Effect.gen(function* () {
    vi.stubGlobal("fetch", () =>
      Promise.resolve({
        ok: false,
        status: 404,
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
      }),
    );
    const loadMeasurer = defaultFetchLoader();
    const failure = yield* Effect.flip(loadMeasurer(requests()));

    expect(failure).toBeInstanceOf(BadgeFontError);
    expect(failure).toMatchObject({
      operation: "fetchFontBytes",
      reason: "HttpStatus",
      src: expect.stringContaining("geist"),
    });
  }),
);

it.effect("font body read failures return a typed read-body error with the cause", () =>
  Effect.gen(function* () {
    const cause = new Error("stream closed");
    vi.stubGlobal("fetch", () =>
      Promise.resolve({
        ok: true,
        status: 200,
        arrayBuffer: () => Promise.reject(cause),
      }),
    );
    const loadMeasurer = defaultFetchLoader();
    const failure = yield* Effect.flip(loadMeasurer(requests()));

    expect(failure).toBeInstanceOf(BadgeFontError);
    expect(failure).toMatchObject({
      operation: "fetchFontBytes",
      reason: "Network",
      src: expect.stringContaining("geist"),
      cause,
    });
  }),
);

it.effect("fontkit parse failures return a typed invalid-font error with the cause", () =>
  Effect.gen(function* () {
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

    const failure = yield* Effect.flip(loadMeasurer(requests()));

    expect(failure).toBeInstanceOf(BadgeFontError);
    expect(failure).toMatchObject({
      operation: "loadFont",
      reason: "FontUnavailable",
      cause,
    });
    expect(failure.src).toContain("geist");
  }),
);

it.effect("the font reader starts downloading before a font has arrived", () =>
  Effect.gen(function* () {
    const events: string[] = [];

    const loadMeasurer = createBadgeFontLoader(
      () =>
        Effect.promise(async () => {
          await new Promise((resolve) => {
            setTimeout(resolve, 5);
          });
          events.push("font arrived");

          return new Uint8Array();
        }),
      () => {
        events.push("reader requested");

        return Promise.resolve({
          create: () => {
            throw new Error("empty font");
          },
        });
      },
    );

    yield* Effect.flip(loadMeasurer(requests()));

    expect(events.indexOf("reader requested")).toBeLessThan(events.indexOf("font arrived"));
  }),
);

it.effect(
  "unexpected defects from a font byte loader reject instead of becoming typed failures",
  () =>
    Effect.gen(function* () {
      const defect = new Error("byte loader bug");
      const loadMeasurer = createBadgeFontLoader(() => Effect.die(defect));

      expect(Cause.squash(yield* Effect.flip(Effect.sandbox(loadMeasurer(requests()))))).toBe(
        defect,
      );
    }),
);

it.live("a typed font failure settles the loader without waiting for sibling font loads", () =>
  Effect.gen(function* () {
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

    const settled = yield* loadMeasurer(requests()).pipe(Effect.timeout("50 millis"), Effect.flip);

    expect(settled).toBe(failure);
  }),
);

import { afterEach, expect, it, vi } from "@effect/vitest";
import { Cause, Effect, Exit } from "effect";
import { rasterizeLogoSet } from "@/features/badges/use-rasterized-logos";

const PNG = { src: "data:image/png;base64,abc", widthPx: 120, heightPx: 80 };

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubBrowser(outcomeFor: (url: string) => "load" | "error", onImageCreated?: () => void) {
  vi.stubGlobal("Image", function ImageStub() {
    onImageCreated?.();

    const listeners: Partial<Record<"load" | "error", (event: Event) => void>> = {};

    return {
      crossOrigin: null,
      naturalWidth: 120,
      naturalHeight: 80,
      get src() {
        return "";
      },
      set src(value: string) {
        const outcome = outcomeFor(value);

        listeners[outcome]?.(new Event(outcome));
      },
      addEventListener(type: "load" | "error", listener: (event: Event) => void) {
        listeners[type] = listener;
      },
    };
  });
  vi.stubGlobal("document", {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: () => {} }),
      toDataURL: () => PNG.src,
    }),
  });
}

it.effect("drops only logos with typed rasterization failures", () =>
  Effect.gen(function* () {
    stubBrowser((url) => (url.includes("sponsor") ? "error" : "load"));

    const logos = yield* rasterizeLogoSet("https://example.org/org.png", [
      "https://example.org/org.png",
      "https://example.org/sponsor.png",
    ]);

    expect(logos).toEqual({ orgLogo: PNG, sponsorLogos: [PNG] });
  }),
);

it.effect("missing logo URLs stay null or absent without rasterizing", () =>
  Effect.gen(function* () {
    let calls = 0;
    stubBrowser(
      () => "load",
      () => {
        calls += 1;
      },
    );

    expect(yield* rasterizeLogoSet(null, [])).toEqual({ orgLogo: null, sponsorLogos: [] });
    expect(calls).toBe(0);
  }),
);

it.effect("unexpected defects from the rasterizer propagate to the caller", () =>
  Effect.gen(function* () {
    const defect = new Error("unexpected painter failure");

    vi.stubGlobal("Image", function ImageStub() {
      throw defect;
    });

    const exit = yield* Effect.exit(rasterizeLogoSet("https://example.org/defect.png", []));

    expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(defect);
  }),
);

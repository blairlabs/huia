import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { rasterizeLogoSet as rasterizeLogoSetEffect } from "@/features/badges/use-rasterized-logos";

function rasterizeLogoSet(orgLogoUrl: string | null, sponsorLogoUrls: string[]) {
  return Effect.runPromise(rasterizeLogoSetEffect(orgLogoUrl, sponsorLogoUrls));
}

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

test("drops only logos with typed rasterization failures", async () => {
  stubBrowser((url) => (url.includes("sponsor") ? "error" : "load"));

  const logos = await rasterizeLogoSet("https://example.org/org.png", [
    "https://example.org/org.png",
    "https://example.org/sponsor.png",
  ]);

  expect(logos).toEqual({ orgLogo: PNG, sponsorLogos: [PNG] });
});

test("missing logo URLs stay null or absent without rasterizing", async () => {
  let calls = 0;
  stubBrowser(
    () => "load",
    () => {
      calls += 1;
    },
  );

  expect(await rasterizeLogoSet(null, [])).toEqual({ orgLogo: null, sponsorLogos: [] });
  expect(calls).toBe(0);
});

test("unexpected defects from the rasterizer propagate to the caller", async () => {
  const defect = new Error("unexpected painter failure");

  vi.stubGlobal("Image", function ImageStub() {
    throw defect;
  });

  await expect(rasterizeLogoSet("https://example.org/defect.png", [])).rejects.toBe(defect);
});

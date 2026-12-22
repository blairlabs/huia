import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { runPdf } from "@/lib/pdf-renderer";

it.effect("a renderer import rejection returns a typed renderer-unavailable error", () =>
  Effect.gen(function* () {
    const cause = new Error("chunk load failed");

    const failure = yield* Effect.flip(
      runPdf("loadRenderer", "RendererUnavailable", () => Promise.reject(cause)),
    );

    expect(failure._tag).toBe("PdfRendererError");
    expect(failure).toMatchObject({
      operation: "loadRenderer",
      reason: "RendererUnavailable",
      cause,
    });
  }),
);

it.effect("a document import rejection returns a typed document-unavailable error", () =>
  Effect.gen(function* () {
    const cause = new Error("document chunk failed");

    const failure = yield* Effect.flip(
      runPdf("loadBadgeDoc", "DocumentUnavailable", () => Promise.reject(cause)),
    );

    expect(failure).toMatchObject({
      operation: "loadBadgeDoc",
      reason: "DocumentUnavailable",
      cause,
    });
  }),
);

it.effect("a PDF render rejection returns a typed render-failed error keeping the cause", () =>
  Effect.gen(function* () {
    const cause = new Error("layout crashed");

    const renderer = {
      pdf: () => ({ toBlob: () => Promise.reject(cause) }),
    };

    const failure = yield* Effect.flip(
      runPdf("renderPdf", "RenderFailed", () => renderer.pdf().toBlob()),
    );

    expect(failure).toMatchObject({
      operation: "renderPdf",
      reason: "RenderFailed",
      cause,
    });
  }),
);

it.effect("a successful PDF render returns the rendered blob", () =>
  Effect.gen(function* () {
    const blob = new Blob(["pdf"]);

    const renderer = {
      pdf: () => ({ toBlob: () => Promise.resolve(blob) }),
    };

    expect(yield* runPdf("renderPdf", "RenderFailed", () => renderer.pdf().toBlob())).toBe(blob);
  }),
);

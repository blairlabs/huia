import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { runPdf } from "@/lib/pdf-renderer";

it.effect("a rejected PDF step returns a typed error keeping its operation, reason and cause", () =>
  Effect.gen(function* () {
    const cause = new Error("chunk load failed");

    const failure = yield* Effect.flip(
      runPdf("loadRenderer", "RendererUnavailable", () => Promise.reject(cause)),
    );

    expect(failure._tag).toBe("PdfRendererError");
    expect(failure).toMatchObject({ operation: "loadRenderer", reason: "RendererUnavailable" });
    expect(failure.cause).toBe(cause);
  }),
);

it.effect("a successful PDF step returns its value", () =>
  Effect.gen(function* () {
    const blob = new Blob(["pdf"]);

    expect(yield* runPdf("renderPdf", "RenderFailed", () => Promise.resolve(blob))).toBe(blob);
  }),
);

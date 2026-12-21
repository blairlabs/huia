import { Effect, Result } from "effect";
import { expect, test } from "vite-plus/test";
import { runPdf } from "@/lib/pdf-renderer";

function run<A, E>(program: Effect.Effect<A, E>) {
  return Effect.runPromise(Effect.result(program));
}

function failureOf<A, E>(result: Result.Result<A, E>): E {
  return Result.match(result, {
    onSuccess: () => {
      throw new Error("Expected failure");
    },
    onFailure: (failure) => failure,
  });
}

test("a renderer import rejection returns a typed renderer-unavailable error", async () => {
  const cause = new Error("chunk load failed");

  const result = await run(
    runPdf("loadRenderer", "RendererUnavailable", () => Promise.reject(cause)),
  );

  const failure = failureOf(result);

  expect(failure._tag).toBe("PdfRendererError");
  expect(failure).toMatchObject({
    operation: "loadRenderer",
    reason: "RendererUnavailable",
    cause,
  });
});

test("a document import rejection returns a typed document-unavailable error", async () => {
  const cause = new Error("document chunk failed");

  const result = await run(
    runPdf("loadBadgeDoc", "DocumentUnavailable", () => Promise.reject(cause)),
  );

  const failure = failureOf(result);

  expect(failure).toMatchObject({
    operation: "loadBadgeDoc",
    reason: "DocumentUnavailable",
    cause,
  });
});

test("a PDF render rejection returns a typed render-failed error keeping the cause", async () => {
  const cause = new Error("layout crashed");

  const renderer = {
    pdf: () => ({ toBlob: () => Promise.reject(cause) }),
  };

  const result = await run(runPdf("renderPdf", "RenderFailed", () => renderer.pdf().toBlob()));
  const failure = failureOf(result);

  expect(failure).toMatchObject({
    operation: "renderPdf",
    reason: "RenderFailed",
    cause,
  });
});

test("a successful PDF render returns the rendered blob", async () => {
  const blob = new Blob(["pdf"]);

  const renderer = {
    pdf: () => ({ toBlob: () => Promise.resolve(blob) }),
  };

  expect(await run(runPdf("renderPdf", "RenderFailed", () => renderer.pdf().toBlob()))).toEqual(
    Result.succeed(blob),
  );
});

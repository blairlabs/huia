import { afterEach, expect, it, vi } from "@effect/vitest";
import { Effect, Fiber, Result } from "effect";
import { TestClock } from "effect/testing";
import { PdfPrintError, printPdfBlob } from "@/lib/print-pdf";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Fakes only the timer that removes the iframe: the Effect scheduler needs the real `setImmediate`. */
function fakeIframeCleanupTimer() {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
}

function stubBrowser(print: () => void, { loads = true } = {}) {
  const events: string[] = [];
  let onLoad: (() => void) | undefined;

  const iframe = {
    style: {},
    contentWindow: { focus: () => events.push("focus"), print },
    addEventListener: (_type: "load", listener: () => void) => {
      onLoad = listener;
    },
    get src() {
      return "";
    },
    set src(url: string) {
      events.push(`src ${url}`);
    },
    remove: () => events.push("remove"),
  };

  vi.stubGlobal("document", {
    createElement: () => iframe,
    body: {
      append: () => {
        events.push("append");

        if (loads) queueMicrotask(() => onLoad?.());
      },
    },
  });
  vi.stubGlobal("URL", {
    createObjectURL: () => "blob:pdf",
    revokeObjectURL: (url: string) => events.push(`revoke ${url}`),
  });
  vi.stubGlobal("window", { setTimeout });

  return events;
}

it.effect("prints once the iframe loads, then removes it after a second", () =>
  Effect.gen(function* () {
    fakeIframeCleanupTimer();
    const events = stubBrowser(() => events.push("print"));

    const result = yield* Effect.result(printPdfBlob(new Blob(["pdf"])));

    expect(result).toEqual(Result.succeed(undefined));
    expect(events).toEqual(["src blob:pdf", "append", "focus", "print"]);

    vi.advanceTimersByTime(1000);
    expect(events.slice(4)).toEqual(["revoke blob:pdf", "remove"]);
  }),
);

it.effect("a print the browser refuses fails with PdfPrintError and still cleans up", () =>
  Effect.gen(function* () {
    fakeIframeCleanupTimer();
    const cause = new Error("print blocked");

    const events = stubBrowser(() => {
      throw cause;
    });

    const result = yield* Effect.result(printPdfBlob(new Blob(["pdf"])));

    expect(result).toEqual(
      Result.fail(new PdfPrintError({ operation: "printPdfBlob", reason: "PrintFailed", cause })),
    );

    vi.advanceTimersByTime(1000);
    expect(events).toContain("remove");
    expect(events).toContain("revoke blob:pdf");
  }),
);

it.effect(
  "an iframe that never loads fails with PdfPrintError after 30 seconds and cleans up",
  () =>
    Effect.gen(function* () {
      fakeIframeCleanupTimer();
      const events = stubBrowser(() => events.push("print"), { loads: false });

      const pending = yield* Effect.forkChild(Effect.result(printPdfBlob(new Blob(["pdf"]))));
      yield* TestClock.adjust("30 seconds");

      expect(yield* Fiber.join(pending)).toEqual(
        Result.fail(new PdfPrintError({ operation: "printPdfBlob", reason: "LoadTimedOut" })),
      );
      expect(events).not.toContain("print");

      vi.advanceTimersByTime(1000);
      expect(events).toContain("remove");
      expect(events).toContain("revoke blob:pdf");
    }),
);

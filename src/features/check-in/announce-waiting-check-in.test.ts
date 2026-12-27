// @vitest-environment happy-dom
import { expect, it } from "@effect/vitest";
import { Deferred, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, vi } from "vite-plus/test";
import type { MockInstance } from "vite-plus/test";
import { toastManager } from "@/components/ui/toast";
import { announceWaitingCheckIn } from "@/features/check-in/announce-waiting-check-in";

let add: MockInstance<typeof toastManager.add>;
let close: MockInstance<typeof toastManager.close>;

beforeEach(() => {
  add = vi.spyOn(toastManager, "add");
  close = vi.spyOn(toastManager, "close");
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Starts a check-in the server answers only when told to. */
const startCheckIn = Effect.fnUntraced(function* (key: string, attendeeName?: string) {
  const answer = yield* Deferred.make<string, string>();

  const fiber = yield* Effect.forkChild(
    Effect.exit(announceWaitingCheckIn(Deferred.await(answer), { key, attendeeName })),
  );

  yield* Effect.yieldNow;

  return { answer, fiber };
});

/** Whether the browser would ask before leaving the page. */
function asksBeforeLeaving() {
  return !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
}

it.effect("a check-in answered within a second shows nothing extra", () =>
  Effect.gen(function* () {
    const { answer, fiber } = yield* startCheckIn("ana", "Ana Tui");
    yield* TestClock.adjust("999 millis");
    yield* Deferred.succeed(answer, "checked in");
    yield* Fiber.join(fiber);
    yield* TestClock.adjust("1 minute");

    expect(add).not.toHaveBeenCalled();
    expect(asksBeforeLeaving()).toBe(false);
  }),
);

it.effect("an unanswered check-in names the person and asks before leaving until it fails", () =>
  Effect.gen(function* () {
    const { answer, fiber } = yield* startCheckIn("ana", "Ana Tui");
    yield* TestClock.adjust("1 second");

    expect(add).toHaveBeenCalledExactlyOnceWith({
      id: "waiting-check-ins",
      type: "loading",
      title: "Ana Tui isn't checked in yet",
      description: "Waiting for the connection. Keep this page open.",
    });
    expect(asksBeforeLeaving()).toBe(true);

    yield* TestClock.adjust("1 hour");

    expect(close).not.toHaveBeenCalled();

    yield* Deferred.fail(answer, "refused");
    yield* Fiber.join(fiber);

    expect(close).toHaveBeenCalledExactlyOnceWith("waiting-check-ins");
    expect(asksBeforeLeaving()).toBe(false);
  }),
);

it.effect("waiting check-ins share one toast, counting a ticket scanned twice once", () =>
  Effect.gen(function* () {
    const ana = yield* startCheckIn("ana", "Ana Tui");
    const scan = yield* startCheckIn("code");
    const repeat = yield* startCheckIn("code");
    yield* TestClock.adjust("1 second");

    expect(add).toHaveBeenLastCalledWith({
      id: "waiting-check-ins",
      type: "loading",
      title: "2 tickets aren't checked in yet",
      description: "Including Ana Tui. Waiting for the connection. Keep this page open.",
    });

    yield* Deferred.succeed(ana.answer, "checked in");
    yield* Fiber.join(ana.fiber);

    expect(add).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "Scanned ticket isn't checked in yet" }),
    );

    for (const { answer, fiber } of [scan, repeat]) {
      yield* Deferred.succeed(answer, "checked in");
      yield* Fiber.join(fiber);
    }

    expect(close).toHaveBeenCalledExactlyOnceWith("waiting-check-ins");
  }),
);

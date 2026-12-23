import { afterEach, expect, it, test, vi } from "@effect/vitest";
import { Clock, Effect, Fiber, Predicate, Result, Tracer } from "effect";
import { TestClock } from "effect/testing";
import type { Id } from "@/convex/_generated/dataModel";
import {
  NotificationHttp,
  NotificationHttpStatusError,
  NotificationUnreachableError,
  notificationEmailError,
  notificationEmailSuppressedError,
  notificationFailure,
  notificationHttpLayer,
  notificationHttpTestLayer,
} from "@/convex/notifications/notificationHttp";
import type {
  NotificationDeliveryError,
  NotificationHttpError,
  NotificationHttpProvider,
  NotificationPayload,
} from "@/convex/notifications/notificationHttp";
import { PUSHOVER_ENDPOINT } from "@/shared/notification-pushover";

const PAYLOAD: NotificationPayload = {
  username: "Huia",
  allowed_mentions: { parse: [] },
  embeds: [
    {
      author: { name: "Huia" },
      title: "Test message",
      description: "Discord is connected to Huia.",
      color: 0,
      fields: [],
      footer: { text: "Huia" },
      timestamp: "2026-01-01T00:00:00.000Z",
    },
  ],
};

const WEBHOOK_TOKEN = "abcdefghijklmnopqrstuvwxyz0123456789_-";
const DISCORD_URL = `https://discord.com/api/webhooks/123456789012345678/${WEBHOOK_TOKEN}`;

// SAFETY: Notification ids are opaque strings; these helpers never touch the database.
// eslint-disable-next-line typescript/no-unsafe-type-assertion -- Notification ids are opaque strings; these helpers never touch the database.
const NOTIFICATION_ID = "notification_1" as Id<"notifications">;

afterEach(() => {
  vi.unstubAllGlobals();
});

type Sent = {
  result: Result.Result<void, NotificationHttpError>;
  /** Milliseconds of test-clock time from the post to each request. */
  calls: number[];
};

/**
 * Runs one post on the test clock against a stubbed `fetch` that answers the nth request with
 * `respond(n)`. Whenever the program sleeps, the clock jumps to its wake-up time.
 */
const send = Effect.fnUntraced(function* (
  respond: (call: number) => Promise<Response>,
  post: (http: NotificationHttp["Service"]) => Effect.Effect<void, NotificationHttpError>,
): Effect.fn.Return<Sent, never, NotificationHttp> {
  const clock = yield* TestClock.testClockWith(Effect.succeed);
  const startedAt = clock.currentTimeMillisUnsafe();
  const calls: number[] = [];

  vi.stubGlobal("fetch", () => {
    calls.push(clock.currentTimeMillisUnsafe() - startedAt);

    return respond(calls.length);
  });

  const fiber = yield* NotificationHttp.use(post).pipe(Effect.result, Effect.forkChild);

  while (fiber.pollUnsafe() === undefined) {
    yield* clock.withLive(Effect.sleep("1 millis"));

    const [next] = clock.stateUnsafe().sleeps;

    if (next) yield* clock.setTime(next[0]);
  }

  return { result: yield* Fiber.join(fiber), calls };
}, Effect.provide(notificationHttpLayer));

function postOnce(provider: NotificationHttpProvider = "Pushover") {
  return (http: NotificationHttp["Service"]) => http.post(PUSHOVER_ENDPOINT, PAYLOAD, provider);
}

function postWithRetry(http: NotificationHttp["Service"]) {
  return http.postWithRetry(PUSHOVER_ENDPOINT, PAYLOAD, "Pushover", Effect.succeed(true));
}

function failureOf({ result }: Sent): NotificationHttpError {
  if (Result.isSuccess(result)) throw new Error("Expected the post to fail");

  return result.failure;
}

function postFailure(response: () => Response, provider?: NotificationHttpProvider) {
  return Effect.map(
    send(() => Promise.resolve(response()), postOnce(provider)),
    failureOf,
  );
}

it.effect(
  "a provider that does not answer in 10 seconds is an unreachable timeout, and is not retried",
  () =>
    Effect.gen(function* () {
      const sent = yield* send(() => new Promise<Response>(() => {}), postWithRetry);

      expect(failureOf(sent)).toBeInstanceOf(NotificationUnreachableError);
      expect(failureOf(sent)).toMatchObject({
        operation: "postNotificationJson",
        reason: "Timeout",
        provider: "Pushover",
      });
      expect(sent.calls).toEqual([0]);
    }),
);

it.effect("a connection failure is an unreachable network error, and is not retried", () =>
  Effect.gen(function* () {
    const cause = new TypeError("fetch failed");
    const sent = yield* send(() => Promise.reject(cause), postWithRetry);

    expect(failureOf(sent)).toBeInstanceOf(NotificationUnreachableError);
    expect(failureOf(sent)).toMatchObject({ reason: "NetworkError", provider: "Pushover" });
    expect(sent.calls).toEqual([0]);
  }),
);

it.effect("an accepted post refuses redirects rather than following them", () =>
  Effect.gen(function* () {
    const inits: Array<RequestInit | undefined> = [];

    vi.stubGlobal("fetch", (_input: RequestInfo | URL, init?: RequestInit) => {
      inits.push(init);

      return Promise.resolve(new Response(null, { status: 204 }));
    });

    yield* NotificationHttp.use(postOnce()).pipe(Effect.provide(notificationHttpLayer));

    expect(inits).toMatchObject([{ method: "POST", redirect: "error" }]);
    expect(new Headers(inits[0]?.headers).get("content-type")).toBe("application/json");
  }),
);

it.effect("HTTP status failures are classified and keep the provider's JSON failure detail", () =>
  Effect.gen(function* () {
    const rejected = yield* postFailure(
      () => new Response(JSON.stringify({ errors: ["user key is invalid"] }), { status: 400 }),
    );

    expect(rejected).toBeInstanceOf(NotificationHttpStatusError);
    expect(rejected).toMatchObject({
      reason: "Rejected",
      provider: "Pushover",
      status: 400,
      detail: "user key is invalid",
    });

    expect(
      yield* postFailure(
        () => new Response(JSON.stringify({ message: "Unknown Webhook" }), { status: 404 }),
        "Discord",
      ),
    ).toMatchObject({ reason: "Rejected", provider: "Discord", detail: "Unknown Webhook" });

    expect(
      yield* postFailure(() => new Response("<html>Bad gateway</html>", { status: 502 })),
    ).toMatchObject({ reason: "ServerError", status: 502, detail: null });

    expect(yield* postFailure(() => new Response(null, { status: 429 }))).toMatchObject({
      reason: "RateLimited",
      status: 429,
    });
  }),
);

it.effect("a known HTTP status is kept when the optional failure body cannot be read", () =>
  Effect.gen(function* () {
    const unreadable = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new RangeError("Invalid typed array length"));
      },
    });

    expect(yield* postFailure(() => new Response(unreadable, { status: 400 }))).toMatchObject({
      reason: "Rejected",
      status: 400,
      detail: null,
    });
  }),
);

it.effect("at most a bounded failure body is read, and the rest is unavailable detail", () =>
  Effect.gen(function* () {
    let pulls = 0;
    const chunk = new TextEncoder().encode(`{"message":"${"x".repeat(8_000)}`);

    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(chunk);
      },
    });

    expect(yield* postFailure(() => new Response(endless, { status: 400 }))).toMatchObject({
      reason: "Rejected",
      status: 400,
      detail: null,
    });
    expect(pulls).toBeLessThan(10);
  }),
);

function chunkedBody(text: string, chunkBytes: number): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  let offset = 0;

  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();

        return;
      }

      controller.enqueue(bytes.slice(offset, offset + chunkBytes));
      offset += chunkBytes;
    },
  });
}

it.effect("an oversized failure body is ignored the same way whatever its chunking", () =>
  Effect.gen(function* () {
    const oversized = JSON.stringify({ message: "x".repeat(50_000) });

    for (const chunkBytes of [oversized.length, 16_384, 1_000]) {
      expect(
        yield* postFailure(() => new Response(chunkedBody(oversized, chunkBytes), { status: 400 })),
      ).toMatchObject({ reason: "Rejected", detail: null });
    }
  }),
);

it.effect("a failure body that fits only after reading it to the end is parsed", () =>
  Effect.gen(function* () {
    const fits = JSON.stringify({ message: "y".repeat(16_000) });

    expect(
      yield* postFailure(() => new Response(chunkedBody(fits, 100), { status: 400 })),
    ).toMatchObject({ reason: "Rejected", detail: "y".repeat(16_000) });
  }),
);

it.effect("a single post is not retried, even on a server error", () =>
  Effect.gen(function* () {
    const sent = yield* send(
      () => Promise.resolve(new Response(null, { status: 503 })),
      postOnce(),
    );

    expect(failureOf(sent)).toMatchObject({ reason: "ServerError", status: 503 });
    expect(sent.calls).toEqual([0]);
  }),
);

it.effect(
  "a retried post waits 2 seconds, then 10 seconds, and returns the third attempt's failure",
  () =>
    Effect.gen(function* () {
      const sent = yield* send(
        (call) =>
          Promise.resolve(new Response(`{"message":"busy ${call}"}`, { status: 500 + call })),
        postWithRetry,
      );

      expect(sent.calls).toEqual([0, 2_000, 12_000]);
      expect(failureOf(sent)).toMatchObject({
        reason: "ServerError",
        status: 503,
        detail: "busy 3",
      });
    }),
);

it.effect("a retried post succeeds after a server error", () =>
  Effect.gen(function* () {
    const sent = yield* send(
      (call) => Promise.resolve(new Response(null, { status: call === 1 ? 502 : 204 })),
      postWithRetry,
    );

    expect(Result.isSuccess(sent.result)).toBe(true);
    expect(sent.calls).toEqual([0, 2_000]);
  }),
);

it.effect("a retried post asks stillWanted after each wait and stops when it answers false", () =>
  Effect.gen(function* () {
    const asked: number[] = [];

    const sent = yield* send(
      () => Promise.resolve(new Response(null, { status: 503 })),
      (http) =>
        http.postWithRetry(
          PUSHOVER_ENDPOINT,
          PAYLOAD,
          "Pushover",
          Effect.map(Clock.currentTimeMillis, (now) => asked.push(now) < 2),
        ),
    );

    expect(sent.calls).toEqual([0, 2_000]);
    expect(asked).toEqual([2_000, 12_000]);
    expect(failureOf(sent)).toMatchObject({
      reason: "ServerError",
      status: 503,
      failedAt: 2_000,
    });
  }),
);

it.effect("a retried post honours a body-only or fractional retry delay", () =>
  Effect.gen(function* () {
    const limits: Array<[ResponseInit, string | null, number]> = [
      [{}, JSON.stringify({ retry_after: 30 }), 30_000],
      [{}, JSON.stringify({ retry_after: 29.57, message: "slow down" }), 30_000],
      [{ headers: { "retry-after": "29.57" } }, null, 30_000],
      [{ headers: { "retry-after": "20" } }, JSON.stringify({ retry_after: 40 }), 20_000],
    ];

    for (const [init, body, retriedAt] of limits) {
      const sent = yield* send(
        (call) =>
          Promise.resolve(
            call === 1
              ? new Response(body, { ...init, status: 429 })
              : new Response(null, { status: 204 }),
          ),
        postWithRetry,
      );

      expect(sent.calls).toEqual([0, retriedAt]);
    }
  }),
);

it.effect("a body-only retry delay over 60 seconds is not retried", () =>
  Effect.gen(function* () {
    const sent = yield* send(
      () => Promise.resolve(new Response(JSON.stringify({ retry_after: 60.5 }), { status: 429 })),
      postWithRetry,
    );

    expect(sent.calls).toEqual([0]);
    expect(failureOf(sent)).toMatchObject({ reason: "RateLimited", status: 429 });
  }),
);

it.effect(
  "a server error asking for a wait over 60 seconds is not retried and stays a provider error",
  () =>
    Effect.gen(function* () {
      const sent = yield* send(
        () =>
          Promise.resolve(new Response(null, { status: 503, headers: { "retry-after": "120" } })),
        postWithRetry,
      );

      expect(sent.calls).toEqual([0]);
      expect(notificationFailure(failureOf(sent))).toEqual({
        reason: "provider-error",
        status: 503,
      });
    }),
);

it.effect(
  "an attempt's 10 seconds cover its failure body, which is released before the backoff",
  () =>
    Effect.gen(function* () {
      let firstBodyCancelled = false;
      const cancelledBeforeRetry: boolean[] = [];

      const stalled = new ReadableStream<Uint8Array>({
        cancel() {
          firstBodyCancelled = true;
        },
      });

      const sent = yield* send((call) => {
        if (call === 1) return Promise.resolve(new Response(stalled, { status: 503 }));

        cancelledBeforeRetry.push(firstBodyCancelled);

        return Promise.resolve(new Response(null, { status: 204 }));
      }, postWithRetry);

      expect(Result.isSuccess(sent.result)).toBe(true);
      expect(sent.calls).toEqual([0, 12_000]);
      expect(cancelledBeforeRetry).toEqual([true]);
    }),
);

it.effect("a failure body that outlasts the attempt keeps its HTTP status", () =>
  Effect.gen(function* () {
    const stalled = new ReadableStream<Uint8Array>();

    expect(yield* postFailure(() => new Response(stalled, { status: 400 }))).toMatchObject({
      reason: "Rejected",
      status: 400,
      detail: null,
    });
  }),
);

it.effect("a retried post honours a Retry-After of up to 60 seconds", () =>
  Effect.gen(function* () {
    const sent = yield* send(
      (call) =>
        Promise.resolve(
          call === 1
            ? new Response(null, { status: 429, headers: { "retry-after": "60" } })
            : new Response(null, { status: 204 }),
        ),
      postWithRetry,
    );

    expect(Result.isSuccess(sent.result)).toBe(true);
    expect(sent.calls).toEqual([0, 60_000]);
  }),
);

it.effect("a Retry-After over 60 seconds is not retried and fails as rate-limited", () =>
  Effect.gen(function* () {
    const sent = yield* send(
      () => Promise.resolve(new Response(null, { status: 429, headers: { "retry-after": "61" } })),
      postWithRetry,
    );

    expect(failureOf(sent)).toMatchObject({ reason: "RateLimited", status: 429 });
    expect(notificationFailure(failureOf(sent))).toEqual({ reason: "rate-limited", status: 429 });
    expect(sent.calls).toEqual([0]);
  }),
);

it.effect("a rejected status is not retried", () =>
  Effect.gen(function* () {
    for (const status of [400, 404, 408]) {
      const sent = yield* send(
        () => Promise.resolve(new Response(null, { status })),
        postWithRetry,
      );

      expect(failureOf(sent)).toMatchObject({ reason: "Rejected", status });
      expect(sent.calls).toEqual([0]);
    }
  }),
);

it.effect("a Discord webhook token reaches no span, error or span exit", () =>
  Effect.gen(function* () {
    const spans: Tracer.NativeSpan[] = [];

    const tracer = Tracer.make({
      span(options) {
        const span = new Tracer.NativeSpan(options);
        spans.push(span);

        return span;
      },
    });

    const postToDiscord = NotificationHttp.use((http) =>
      http.post(DISCORD_URL, PAYLOAD, "Discord"),
    ).pipe(
      Effect.result,
      Effect.provide(notificationHttpLayer),
      Effect.provideService(Tracer.Tracer, tracer),
    );

    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        new Response(
          JSON.stringify({ message: `Unknown webhook ${DISCORD_URL}` }).replaceAll(
            "_",
            String.raw`\u005f`,
          ),
          { status: 404 },
        ),
      ),
    );
    const rejected = yield* postToDiscord;

    expect(JSON.stringify(rejected)).toContain("Unknown webhook");

    vi.stubGlobal("fetch", () => Promise.reject(new TypeError(`fetch failed for ${DISCORD_URL}`)));
    const unreachable = yield* postToDiscord;

    const clientSpans = spans.filter((span) => span.kind === "client");

    expect(clientSpans.map((span) => span.attributes.get("url.full"))).toEqual([
      "https://discord.com/api/webhooks/123456789012345678/REDACTED",
      "https://discord.com/api/webhooks/123456789012345678/REDACTED",
    ]);
    expect(clientSpans[0]?.attributes.get("http.response.status_code")).toBe(404);
    expect(clientSpans[1]?.attributes.get("error.type")).toBe("TransportError");

    const recorded = spans.map((span) => [
      span.name,
      [...span.attributes],
      Predicate.isTagged(span.status, "Ended") ? String(span.status.exit) : null,
    ]);

    expect(JSON.stringify([recorded, rejected, unreachable])).not.toContain(WEBHOOK_TOKEN);
    expect(String(unreachable)).toContain("NotificationUnreachableError");
  }),
);

it.effect("an unparsed endpoint is a defect that leaves out the URL", () =>
  Effect.gen(function* () {
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null)));
    vi.stubGlobal("fetch", fetchMock);

    const exit = yield* NotificationHttp.use((http) =>
      http.post(`not a url ${WEBHOOK_TOKEN}`, PAYLOAD, "Discord"),
    ).pipe(Effect.provide(notificationHttpLayer), Effect.exit);

    expect(exit._tag).toBe("Failure");
    expect(String(exit)).toContain("Outbound request could not be built");
    expect(String(exit)).not.toContain(WEBHOOK_TOKEN);
    expect(fetchMock).not.toHaveBeenCalled();
  }),
);

it.effect("notificationHttpTestLayer accepts every payload without calling fetch", () =>
  Effect.gen(function* () {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    yield* NotificationHttp.use((http) =>
      Effect.andThen(
        postOnce()(http),
        http.postWithRetry(DISCORD_URL, PAYLOAD, "Discord", Effect.succeed(true)),
      ),
    ).pipe(Effect.provide(notificationHttpTestLayer));

    expect(fetchMock).not.toHaveBeenCalled();
  }),
);

function httpStatusError(
  reason: NotificationHttpStatusError["reason"],
  status: number,
): NotificationHttpStatusError {
  return new NotificationHttpStatusError({
    operation: "postNotificationJson",
    reason,
    provider: "Discord",
    status,
    failedAt: 0,
    detail: null,
    message: "HTTP failure",
  });
}

function unreachableError(reason: NotificationUnreachableError["reason"]) {
  return new NotificationUnreachableError({
    operation: "postNotificationJson",
    reason,
    provider: "Discord",
    message: "unreachable",
  });
}

test("each delivery error is recorded as its failure reason", () => {
  const failures: NotificationDeliveryError[] = [
    unreachableError("Timeout"),
    unreachableError("NetworkError"),
    httpStatusError("RateLimited", 429),
    httpStatusError("ServerError", 503),
    httpStatusError("Rejected", 404),
    notificationEmailError(NOTIFICATION_ID, "NotConfigured"),
    notificationEmailError(NOTIFICATION_ID, "Rejected"),
    notificationEmailSuppressedError(NOTIFICATION_ID, "hard_bounce"),
    notificationEmailSuppressedError(NOTIFICATION_ID, "complaint"),
  ];

  expect(failures.map(notificationFailure)).toEqual([
    { reason: "unreachable" },
    { reason: "unreachable" },
    { reason: "rate-limited", status: 429 },
    { reason: "provider-error", status: 503 },
    { reason: "rejected", status: 404 },
    { reason: "email-not-configured" },
    { reason: "email-rejected" },
    { reason: "email-suppressed-bounce" },
    { reason: "email-suppressed-complaint" },
  ]);
});

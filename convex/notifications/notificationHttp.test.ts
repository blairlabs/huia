import { Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import type { Id } from "@/convex/_generated/dataModel";
import {
  NotificationHttpStatusError,
  NotificationUnreachableError,
  notificationEmailError,
  notificationEmailSuppressedError,
  notificationFailureText,
  notificationRetryDelayMs,
  postNotificationJson,
} from "@/convex/notifications/notificationHttp";
import type {
  NotificationDeliveryError,
  NotificationPayload,
} from "@/convex/notifications/notificationHttp";
import { PUSHOVER_ENDPOINT } from "@/shared/notification-pushover";

const PAYLOAD: NotificationPayload = {
  username: "Huia",
  allowed_mentions: { parse: [] },
  embeds: [],
};

// SAFETY: Notification ids are opaque strings; these helpers never touch the database.
// eslint-disable-next-line typescript/no-unsafe-type-assertion -- Notification ids are opaque strings; these helpers never touch the database.
const NOTIFICATION_ID = "notification_1" as Id<"notifications">;

afterEach(() => {
  vi.unstubAllGlobals();
});

function respondWith(response: Response) {
  vi.stubGlobal("fetch", () => Promise.resolve(response));
}

function rejectWith(cause: Error) {
  vi.stubGlobal("fetch", () => Promise.reject(cause));
}

async function postFailure(provider: "Discord" | "Pushover" = "Pushover") {
  const result = await postNotificationJson(PUSHOVER_ENDPOINT, PAYLOAD, provider);

  if (Result.isSuccess(result)) throw new Error("Expected the post to fail");

  return result.failure;
}

test("postNotificationJson returns a timeout failure when the provider does not answer in time", async () => {
  const cause = new DOMException("The operation timed out", "TimeoutError");
  rejectWith(cause);

  const failure = await postFailure("Discord");

  expect(failure).toBeInstanceOf(NotificationUnreachableError);
  expect(failure).toMatchObject({
    operation: "postNotificationJson",
    reason: "Timeout",
    provider: "Discord",
    cause,
  });
});

test("postNotificationJson returns a network failure when the connection fails", async () => {
  const cause = new TypeError("fetch failed");
  rejectWith(cause);

  const failure = await postFailure();

  expect(failure).toBeInstanceOf(NotificationUnreachableError);
  expect(failure).toMatchObject({
    operation: "postNotificationJson",
    reason: "NetworkError",
    provider: "Pushover",
    cause,
  });
});

test("postNotificationJson returns a rate limit with the provider's retry-after delay", async () => {
  respondWith(
    new Response(JSON.stringify({ retry_after: 30 }), {
      status: 429,
      headers: { "retry-after": "180" },
    }),
  );

  const failure = await postFailure();

  expect(failure).toBeInstanceOf(NotificationHttpStatusError);
  expect(failure).toMatchObject({ reason: "RateLimited", status: 429, retryAfterMs: 180_000 });

  respondWith(new Response(JSON.stringify({ retry_after: 30 }), { status: 429 }));
  expect(await postFailure()).toMatchObject({ retryAfterMs: 30_000 });
});

test("postNotificationJson classifies HTTP status failures and reads JSON failure details", async () => {
  respondWith(new Response(JSON.stringify({ errors: ["user key is invalid"] }), { status: 400 }));

  const rejected = await postFailure();

  expect(rejected).toBeInstanceOf(NotificationHttpStatusError);
  expect(rejected).toMatchObject({
    reason: "Rejected",
    provider: "Pushover",
    status: 400,
    detail: "user key is invalid",
  });

  respondWith(new Response("<html>Bad gateway</html>", { status: 502 }));

  const serverError = await postFailure();

  expect(serverError).toBeInstanceOf(NotificationHttpStatusError);
  expect(serverError).toMatchObject({ reason: "ServerError", status: 502 });
  expect(serverError).toMatchObject({ detail: null });
});

test("postNotificationJson keeps a known HTTP status when the optional failure body cannot be read", async () => {
  const unreadable = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.error(new RangeError("Invalid typed array length"));
    },
  });

  respondWith(new Response(unreadable, { status: 503, headers: { "retry-after": "5" } }));

  const failure = await postFailure();

  expect(failure).toBeInstanceOf(NotificationHttpStatusError);
  expect(failure).toMatchObject({
    reason: "ServerError",
    status: 503,
    retryAfterMs: 5_000,
    detail: null,
  });
  expect(notificationRetryDelayMs(failure, 0)).toBe(2_000);
});

test("postNotificationJson reads at most a bounded failure body and treats the rest as unavailable detail", async () => {
  let pulls = 0;
  const chunk = new TextEncoder().encode(`{"message":"${"x".repeat(8_000)}`);

  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1;
      controller.enqueue(chunk);
    },
  });

  respondWith(new Response(endless, { status: 429 }));

  const failure = await postFailure();

  expect(failure).toMatchObject({ reason: "RateLimited", status: 429, detail: null });
  expect(pulls).toBeLessThan(10);
});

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

test("postNotificationJson ignores an oversized failure body the same way whatever its chunking", async () => {
  const oversized = JSON.stringify({ retry_after: 30, message: "x".repeat(50_000) });

  for (const chunkBytes of [oversized.length, 16_384, 1_000]) {
    respondWith(new Response(chunkedBody(oversized, chunkBytes), { status: 429 }));

    expect(await postFailure()).toMatchObject({
      reason: "RateLimited",
      retryAfterMs: 2_000,
      detail: null,
    });
  }

  respondWith(
    new Response(chunkedBody(oversized, 16_384), {
      status: 429,
      headers: { "retry-after": "180" },
    }),
  );
  expect(await postFailure()).toMatchObject({ retryAfterMs: 180_000, detail: null });
});

test("postNotificationJson parses a failure body that fits only after reading it to the end", async () => {
  const fits = JSON.stringify({ retry_after: 30, message: "y".repeat(16_000) });

  respondWith(new Response(chunkedBody(fits, 100), { status: 429 }));

  expect(await postFailure()).toMatchObject({
    reason: "RateLimited",
    retryAfterMs: 30_000,
    detail: "y".repeat(300),
  });
});

test("postNotificationJson succeeds when the provider accepts the payload", async () => {
  respondWith(new Response(null, { status: 204 }));

  expect(Result.isSuccess(await postNotificationJson(PUSHOVER_ENDPOINT, PAYLOAD, "Pushover"))).toBe(
    true,
  );
});

test("postNotificationJson propagates an unparsed endpoint and unexpected fetch defects", async () => {
  const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null)));
  vi.stubGlobal("fetch", fetchMock);

  await expect(postNotificationJson("not a url", PAYLOAD, "Discord")).rejects.toThrow(
    "Notification endpoint must be a parsed URL",
  );
  expect(fetchMock).not.toHaveBeenCalled();

  rejectWith(new RangeError("broken invariant"));

  await expect(postNotificationJson(PUSHOVER_ENDPOINT, PAYLOAD, "Pushover")).rejects.toThrow(
    "broken invariant",
  );
});

function httpStatusError(
  reason: NotificationHttpStatusError["reason"],
  status: number,
): NotificationHttpStatusError {
  return new NotificationHttpStatusError({
    operation: "postNotificationJson",
    reason,
    provider: "Discord",
    status,
    retryAfterMs: 180_000,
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
    cause: null,
  });
}

test("only rate limits and server errors are retried, rate limits after the provider's delay", () => {
  const failures: Array<[NotificationDeliveryError, number | null]> = [
    [httpStatusError("RateLimited", 429), 180_000],
    [httpStatusError("ServerError", 503), 10_000],
    [httpStatusError("Rejected", 404), null],
    [unreachableError("Timeout"), null],
    [unreachableError("NetworkError"), null],
    [notificationEmailError(NOTIFICATION_ID, "Rejected"), null],
    [notificationEmailSuppressedError(NOTIFICATION_ID, "hard_bounce"), null],
  ];

  for (const [failure, delay] of failures) {
    expect(notificationRetryDelayMs(failure, 1)).toBe(delay);
  }
});

test("failure text keeps the recorded Notification copy for each failure", () => {
  const failures: NotificationDeliveryError[] = [
    unreachableError("Timeout"),
    unreachableError("NetworkError"),
    httpStatusError("RateLimited", 429),
    httpStatusError("Rejected", 404),
    notificationEmailError(NOTIFICATION_ID, "NotConfigured"),
    notificationEmailError(NOTIFICATION_ID, "Rejected"),
    notificationEmailSuppressedError(NOTIFICATION_ID, "complaint"),
  ];

  expect(failures.map((failure) => notificationFailureText(failure, "Test email failed"))).toEqual([
    "Could not reach Discord. Check Discord, then send a test message.",
    "Could not reach Discord. Check Discord, then send a test message.",
    "Discord rate limited the request. Wait a few minutes, then send a test message.",
    "Discord responded with 404. Check the Discord connection, then send a test message.",
    "Email delivery is not configured. Ask the person who runs Huia to set it up.",
    "Test email failed",
    "Email not sent: this address marked an earlier email as spam",
  ]);
});

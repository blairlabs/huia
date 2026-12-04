/// <reference types="vite/client" />
import { randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";
import { expect, test } from "vite-plus/test";
import {
  fetchProtectedImage,
  protectedHttpsFetch,
  RESPONSE_TOO_LARGE_ERROR_CODE,
} from "@/convex/lib/protectedFetchNode";
import {
  makeValidPngOfSize,
  VALID_1X1_JPEG,
  VALID_1X1_PNG,
  VALID_1X1_WEBP,
} from "@/shared/image-test-fixtures";
import { EVENT_IMAGE_MAX_BYTES, ICON_MAX_BYTES } from "@/shared/limits";

function trackingStream(chunks: readonly Uint8Array[]) {
  const state = { pullCount: 0, cancelled: false };
  let index = 0;

  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        state.pullCount += 1;
        const chunk = chunks[index];

        if (!chunk) {
          controller.close();

          return;
        }

        index += 1;
        controller.enqueue(chunk);
      },
      cancel() {
        state.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );

  return { stream, state };
}

function urlWithCredentials(baseUrl: string): string {
  const url = new URL(baseUrl);
  url.username = "reader";
  url.password = "demo";

  return url.href;
}

test.each([
  ["https://127.0.0.1/image.png", "public address"],
  ["https://10.0.0.1/image.png", "public address"],
  ["https://169.254.169.254/latest/meta-data/", "public address"],
  ["https://[::1]/image.png", "public address"],
  ["https://localhost/image.png", "public address"],
  ["http://cdn.example.com/image.png", "must use https"],
  [urlWithCredentials("https://cdn.example.com/image.png"), "must not include credentials"],
])("the real protected Node fetcher refuses %s", async (url, expectedError) => {
  await expect(
    fetchProtectedImage({
      url,
      maxBytes: EVENT_IMAGE_MAX_BYTES,
      label: "Event image",
    }),
  ).rejects.toThrow(expectedError);
});

test("fetchProtectedImage accepts valid PNG, JPEG, WebP, and application/octet-stream with valid image bytes", async () => {
  for (const [bytes, headerType, expectedType] of [
    [VALID_1X1_PNG, "image/png", "image/png"],
    [VALID_1X1_JPEG, "image/jpeg", "image/jpeg"],
    [VALID_1X1_WEBP, "image/webp", "image/webp"],
    [VALID_1X1_PNG, "application/octet-stream", "image/png"],
  ] as const) {
    const fetcher: ClientMetadataResourceFetch = () =>
      Promise.resolve(
        new Response(bytes, { status: 200, headers: { "content-type": headerType } }),
      );

    const image = await fetchProtectedImage({
      url: "https://cdn.example.com/picture",
      maxBytes: ICON_MAX_BYTES,
      label: "Organisation icon",
      fetcher,
    });

    expect(image.contentType).toBe(expectedType);
    expect([...image.bytes]).toEqual([...bytes]);
  }
});

test.each([301, 302, 303, 307, 308])(
  "fetchProtectedImage rejects HTTP %i redirects without following or reading the body",
  async (status) => {
    const { stream, state } = trackingStream([VALID_1X1_PNG]);

    const fetcher: ClientMetadataResourceFetch = () =>
      Promise.resolve(
        new Response(stream, {
          status,
          headers: { location: "https://other.example.com/image.png" },
        }),
      );

    await expect(
      fetchProtectedImage({
        url: "https://cdn.example.com/redirect",
        maxBytes: EVENT_IMAGE_MAX_BYTES,
        label: "Event image",
        fetcher,
      }),
    ).rejects.toThrow("without redirecting");

    expect(state.pullCount).toBe(0);
    expect(state.cancelled).toBe(true);
  },
);

test("fetchProtectedImage rejects non-2xx responses and disallowed Content-Type headers before reading the body", async () => {
  const notFound = trackingStream([new TextEncoder().encode("not found")]);

  await expect(
    fetchProtectedImage({
      url: "https://cdn.example.com/missing.png",
      maxBytes: EVENT_IMAGE_MAX_BYTES,
      label: "Event image",
      fetcher: () => Promise.resolve(new Response(notFound.stream, { status: 404 })),
    }),
  ).rejects.toThrow("HTTP 404");

  expect(notFound.state.pullCount).toBe(0);
  expect(notFound.state.cancelled).toBe(true);

  const svg = trackingStream([new TextEncoder().encode("<svg></svg>")]);

  await expect(
    fetchProtectedImage({
      url: "https://cdn.example.com/vector.svg",
      maxBytes: EVENT_IMAGE_MAX_BYTES,
      label: "Event image",
      fetcher: () =>
        Promise.resolve(
          new Response(svg.stream, {
            status: 200,
            headers: { "content-type": "image/svg+xml" },
          }),
        ),
    }),
  ).rejects.toThrow("WebP, PNG, or JPEG");

  expect(svg.state.pullCount).toBe(0);
  expect(svg.state.cancelled).toBe(true);
});

test("fetchProtectedImage rejects spoofed Content-Type headers and truncated images", async () => {
  await expect(
    fetchProtectedImage({
      url: "https://cdn.example.com/spoofed.png",
      maxBytes: EVENT_IMAGE_MAX_BYTES,
      label: "Event image",
      fetcher: () =>
        Promise.resolve(
          new Response("<html>not an image</html>", {
            status: 200,
            headers: { "content-type": "image/png" },
          }),
        ),
    }),
  ).rejects.toThrow("WebP, PNG, or JPEG");

  await expect(
    fetchProtectedImage({
      url: "https://cdn.example.com/truncated.png",
      maxBytes: EVENT_IMAGE_MAX_BYTES,
      label: "Event image",
      fetcher: () =>
        Promise.resolve(
          new Response(VALID_1X1_PNG.subarray(0, 16), {
            status: 200,
            headers: { "content-type": "image/png" },
          }),
        ),
    }),
  ).rejects.toThrow("WebP, PNG, or JPEG");
});

test("fetchProtectedImage enforces Content-Length fast-reject and streaming byte caps at ICON_MAX_BYTES and EVENT_IMAGE_MAX_BYTES", async () => {
  const exactIcon = await fetchProtectedImage({
    url: "https://cdn.example.com/icon.png",
    maxBytes: ICON_MAX_BYTES,
    label: "Organisation icon",
    fetcher: () =>
      Promise.resolve(
        new Response(makeValidPngOfSize(ICON_MAX_BYTES), {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
      ),
  });

  expect(exactIcon.bytes.byteLength).toBe(ICON_MAX_BYTES);

  const fastRejected = trackingStream([makeValidPngOfSize(1024)]);

  await expect(
    fetchProtectedImage({
      url: "https://cdn.example.com/huge-icon.png",
      maxBytes: ICON_MAX_BYTES,
      label: "Organisation icon",
      fetcher: () =>
        Promise.resolve(
          new Response(fastRejected.stream, {
            status: 200,
            headers: {
              "content-type": "image/png",
              "content-length": String(ICON_MAX_BYTES + 1),
            },
          }),
        ),
    }),
  ).rejects.toThrow("Organisation icon must be under 512 KB");

  expect(fastRejected.state.pullCount).toBe(0);
  expect(fastRejected.state.cancelled).toBe(true);

  const oversizedPng = makeValidPngOfSize(ICON_MAX_BYTES + 1);

  const overflowing = trackingStream([
    oversizedPng.subarray(0, 256 * 1024),
    oversizedPng.subarray(256 * 1024, 512 * 1024),
    oversizedPng.subarray(512 * 1024),
  ]);

  await expect(
    fetchProtectedImage({
      url: "https://cdn.example.com/lying-length.png",
      maxBytes: ICON_MAX_BYTES,
      label: "Organisation icon",
      fetcher: () =>
        Promise.resolve(
          new Response(overflowing.stream, {
            status: 200,
            headers: {
              "content-type": "image/png",
              "content-length": "100",
            },
          }),
        ),
    }),
  ).rejects.toThrow("Organisation icon must be under 512 KB");

  expect(overflowing.state.cancelled).toBe(true);

  const oversizedEventResult = await protectedHttpsFetch({
    url: "https://cdn.example.com/huge-banner.png",
    method: "GET",
    headers: [],
    maxBytes: EVENT_IMAGE_MAX_BYTES,
    timeoutMs: 5000,
    fetcher: () =>
      Promise.resolve(
        new Response(makeValidPngOfSize(EVENT_IMAGE_MAX_BYTES + 1), {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
      ),
  });

  expect(oversizedEventResult).toMatchObject({
    kind: "error",
    code: RESPONSE_TOO_LARGE_ERROR_CODE,
  });
});

test("fetchProtectedImage requests identity encoding, decodes gzip with a decoded byte cap, and rejects unsupported encodings", async () => {
  const seenHeaders: Headers[] = [];
  const gzippedPng = gzipSync(VALID_1X1_PNG);

  const image = await fetchProtectedImage({
    url: "https://cdn.example.com/compressed.png",
    maxBytes: ICON_MAX_BYTES,
    label: "Organisation icon",
    fetcher: (_input, init) => {
      seenHeaders.push(new Headers(init?.headers));

      return Promise.resolve(
        new Response(gzippedPng, {
          status: 200,
          headers: {
            "content-type": "image/png",
            "content-encoding": "gzip",
          },
        }),
      );
    },
  });

  expect(seenHeaders[0]?.get("accept-encoding")).toBe("identity");
  expect(image.contentType).toBe("image/png");
  expect([...image.bytes]).toEqual([...VALID_1X1_PNG]);

  const nearLimitPng = makeValidPngOfSize(ICON_MAX_BYTES, randomBytes(ICON_MAX_BYTES));
  const gzippedNearLimit = gzipSync(nearLimitPng);

  expect(gzippedNearLimit.byteLength).toBeGreaterThan(ICON_MAX_BYTES);

  const decodedNearLimit = await fetchProtectedImage({
    url: "https://cdn.example.com/incompressible-icon.png",
    maxBytes: ICON_MAX_BYTES,
    label: "Organisation icon",
    fetcher: () =>
      Promise.resolve(
        new Response(gzippedNearLimit, {
          status: 200,
          headers: {
            "content-type": "image/png",
            "content-encoding": "gzip",
            "content-length": String(gzippedNearLimit.byteLength),
          },
        }),
      ),
  });

  expect(decodedNearLimit.bytes.byteLength).toBe(ICON_MAX_BYTES);

  const gzippedOverLimit = gzipSync(makeValidPngOfSize(ICON_MAX_BYTES + 1));

  expect(gzippedOverLimit.byteLength).toBeLessThan(ICON_MAX_BYTES);

  await expect(
    fetchProtectedImage({
      url: "https://cdn.example.com/bomb.png",
      maxBytes: ICON_MAX_BYTES,
      label: "Organisation icon",
      fetcher: () =>
        Promise.resolve(
          new Response(gzippedOverLimit, {
            status: 200,
            headers: {
              "content-type": "image/png",
              "content-encoding": "gzip",
            },
          }),
        ),
    }),
  ).rejects.toThrow("Organisation icon must be under 512 KB");

  const unsupported = trackingStream([VALID_1X1_PNG]);

  await expect(
    fetchProtectedImage({
      url: "https://cdn.example.com/unsupported-encoding.png",
      maxBytes: ICON_MAX_BYTES,
      label: "Organisation icon",
      fetcher: () =>
        Promise.resolve(
          new Response(unsupported.stream, {
            status: 200,
            headers: {
              "content-type": "image/png",
              "content-encoding": "compress",
            },
          }),
        ),
    }),
  ).rejects.toThrow("unsupported Content-Encoding");

  expect(unsupported.state.pullCount).toBe(0);
  expect(unsupported.state.cancelled).toBe(true);
});

test("fetchProtectedImage aborts stalled streams on timeout", async () => {
  let cancelled = false;

  const stalledStream = new ReadableStream<Uint8Array>({
    pull() {
      return new Promise(() => {});
    },
    cancel() {
      cancelled = true;
    },
  });

  await expect(
    fetchProtectedImage({
      url: "https://cdn.example.com/slow.png",
      maxBytes: ICON_MAX_BYTES,
      label: "Organisation icon",
      timeoutMs: 40,
      fetcher: () =>
        Promise.resolve(
          new Response(stalledStream, {
            status: 200,
            headers: { "content-type": "image/png" },
          }),
        ),
    }),
  ).rejects.toThrow("Image download timed out");

  expect(cancelled).toBe(true);
});

/// <reference types="vite/client" />
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";
import { expect, test } from "vite-plus/test";
import {
  fetchProtectedImage,
  protectedHttpsFetch,
  RESPONSE_TOO_LARGE_ERROR_CODE,
} from "@/convex/lib/protectedFetchNode";
import { OUTBOUND_USER_AGENT } from "@/convex/lib/outboundUserAgent";
import { createPngOfSize, TINY_JPEG, TINY_PNG, TINY_WEBP } from "@/shared/image-test-fixtures";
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
  ["not a url", "The image URL is not a valid URL. Check it and try again."],
  ["http://cdn.example.com/image.png", "Use an https image URL."],
  [
    urlWithCredentials("https://cdn.example.com/image.png"),
    "Remove the username and password from the image URL.",
  ],
])("the real protected Node fetcher refuses %s", async (url, expectedError) => {
  await expect(
    fetchProtectedImage({
      url,
      maxBytes: EVENT_IMAGE_MAX_BYTES,
      label: "Event image",
    }),
  ).rejects.toThrow(expectedError);
});

test.each([
  ["the prefix outside the ORCHID blocks", "https://[2001:1::1]/image.png"],
  ["the ORCHIDv1 block", "https://[2001:10::1]/image.png"],
  ["the ORCHIDv2 block", "https://[2001:20::1]/image.png"],
])("the protected fetcher refuses 2001::/23 (%s) before any request", async (_label, url) => {
  const result = await protectedHttpsFetch({
    url,
    method: "GET",
    headers: [],
    maxBytes: EVENT_IMAGE_MAX_BYTES,
    timeoutMs: 5000,
  });

  expect(result).toEqual({
    kind: "error",
    message: "metadata hostname must resolve only to public-routable addresses",
    code: null,
  });
});

test("fetchProtectedImage accepts PNG, JPEG, WebP, and application/octet-stream with valid magic bytes", async () => {
  for (const [bytes, headerType, expectedType] of [
    [TINY_PNG, "image/png", "image/png"],
    [TINY_JPEG, "image/jpeg", "image/jpeg"],
    [TINY_WEBP, "image/webp", "image/webp"],
    [TINY_PNG, "application/octet-stream", "image/png"],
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
    const { stream, state } = trackingStream([TINY_PNG]);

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

test("fetchProtectedImage rejects non-200 responses and disallowed Content-Type headers before reading the body", async () => {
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

  const partial = trackingStream([TINY_PNG.subarray(0, 8)]);

  await expect(
    fetchProtectedImage({
      url: "https://cdn.example.com/partial.png",
      maxBytes: EVENT_IMAGE_MAX_BYTES,
      label: "Event image",
      fetcher: () =>
        Promise.resolve(
          new Response(partial.stream, {
            status: 206,
            headers: {
              "content-type": "image/png",
              "content-range": "bytes 0-7/67",
            },
          }),
        ),
    }),
  ).rejects.toThrow("HTTP 206");

  expect(partial.state.pullCount).toBe(0);
  expect(partial.state.cancelled).toBe(true);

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
  ).rejects.toThrow("Use a WebP, PNG or JPEG image.");

  expect(svg.state.pullCount).toBe(0);
  expect(svg.state.cancelled).toBe(true);
});

test("fetchProtectedImage rejects spoofed Content-Type headers when magic bytes are not an allowed image", async () => {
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
  ).rejects.toThrow(/^Use a WebP, PNG or JPEG image\.$/);
});

test("fetchProtectedImage tells the agent to use another image when the body is empty", async () => {
  await expect(
    fetchProtectedImage({
      url: "https://cdn.example.com/empty.png",
      maxBytes: EVENT_IMAGE_MAX_BYTES,
      label: "Event image",
      fetcher: () =>
        Promise.resolve(
          new Response(new Uint8Array(), {
            status: 200,
            headers: { "content-type": "image/png" },
          }),
        ),
    }),
  ).rejects.toThrow(/^The image is empty\. Use another image\.$/);
});

test("fetchProtectedImage enforces Content-Length fast-reject and streaming byte caps at ICON_MAX_BYTES and EVENT_IMAGE_MAX_BYTES", async () => {
  const exactIcon = await fetchProtectedImage({
    url: "https://cdn.example.com/icon.png",
    maxBytes: ICON_MAX_BYTES,
    label: "Organisation icon",
    fetcher: () =>
      Promise.resolve(
        new Response(createPngOfSize(ICON_MAX_BYTES), {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
      ),
  });

  expect(exactIcon.bytes.byteLength).toBe(ICON_MAX_BYTES);

  const fastRejected = trackingStream([createPngOfSize(1024)]);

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
  ).rejects.toThrow("Organisation icon must be under 512 KB. Use a smaller image.");

  expect(fastRejected.state.pullCount).toBe(0);
  expect(fastRejected.state.cancelled).toBe(true);

  const oversizedPng = createPngOfSize(ICON_MAX_BYTES + 1);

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
  ).rejects.toThrow("Organisation icon must be under 512 KB. Use a smaller image.");

  expect(overflowing.state.cancelled).toBe(true);

  const oversizedEventResult = await protectedHttpsFetch({
    url: "https://cdn.example.com/huge-banner.png",
    method: "GET",
    headers: [],
    maxBytes: EVENT_IMAGE_MAX_BYTES,
    timeoutMs: 5000,
    fetcher: () =>
      Promise.resolve(
        new Response(createPngOfSize(EVENT_IMAGE_MAX_BYTES + 1), {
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

test("fetchProtectedImage requests identity encoding and rejects non-identity Content-Encoding before reading the body", async () => {
  const seenHeaders: Headers[] = [];

  const identityImage = await fetchProtectedImage({
    url: "https://cdn.example.com/identity.png",
    maxBytes: ICON_MAX_BYTES,
    label: "Organisation icon",
    fetcher: (_input, init) => {
      seenHeaders.push(new Headers(init?.headers));

      return Promise.resolve(
        new Response(TINY_PNG, {
          status: 200,
          headers: {
            "content-type": "image/png",
            "content-encoding": "identity",
          },
        }),
      );
    },
  });

  expect(seenHeaders[0]?.get("accept-encoding")).toBe("identity");
  expect(seenHeaders[0]?.get("user-agent")).toBe(OUTBOUND_USER_AGENT);
  expect(identityImage.contentType).toBe("image/png");

  const gzipped = trackingStream([TINY_PNG]);

  await expect(
    fetchProtectedImage({
      url: "https://cdn.example.com/gzipped.png",
      maxBytes: ICON_MAX_BYTES,
      label: "Organisation icon",
      fetcher: () =>
        Promise.resolve(
          new Response(gzipped.stream, {
            status: 200,
            headers: {
              "content-type": "image/png",
              "content-encoding": "gzip",
            },
          }),
        ),
    }),
  ).rejects.toThrow("unsupported Content-Encoding");

  expect(gzipped.state.pullCount).toBe(0);
  expect(gzipped.state.cancelled).toBe(true);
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

test("protectedHttpsFetch reports an oversized response with the too-large code and the caller's message", async () => {
  const tooLargeMessage = "The client metadata response is larger than 4 bytes";

  for (const headers of [new Headers({ "content-length": "5" }), new Headers()]) {
    const result = await protectedHttpsFetch({
      url: "https://client.example/metadata.json",
      method: "GET",
      headers: [],
      maxBytes: 4,
      timeoutMs: 5000,
      tooLargeMessage,
      fetcher: () => Promise.resolve(new Response("12345", { status: 200, headers })),
    });

    expect(result).toEqual({
      kind: "error",
      message: tooLargeMessage,
      code: RESPONSE_TOO_LARGE_ERROR_CODE,
    });
  }
});

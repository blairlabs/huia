/// <reference types="vite/client" />
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { expect, test } from "vite-plus/test";
import { internal } from "@/convex/_generated/api";
import { createClientMetadataFetch } from "@/convex/lib/oauthClientMetadata";
import type { ClientMetadataResult } from "@/convex/lib/oauthClientMetadata";
import schema from "@/convex/schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const DOCUMENT_URL = "https://client.example/oauth/client.json";

function fetchAnswering(result: ClientMetadataResult) {
  const requests: unknown[] = [];

  const fetchResource = createClientMetadataFetch((request) => {
    requests.push(request);

    return Promise.resolve(result);
  });

  return { fetchResource, requests };
}

test("the pinned fetcher refuses a client metadata URL on a private address", async () => {
  const t = convexTest(schema, modules);

  const result = await t.action(internal.oauthClientMetadata.fetchResource, {
    url: "https://10.0.0.1/oauth/client.json",
    method: "GET",
    headers: [],
  });

  expect(result).toEqual({
    kind: "error",
    message: "metadata hostname must resolve only to public-routable addresses",
    code: null,
  });
});

test("a fetched document reaches the CIMD plugin as the response the action saw", async () => {
  const body = new TextEncoder().encode('{"client_id":"x"}');

  const { fetchResource, requests } = fetchAnswering({
    kind: "response",
    status: 200,
    headers: [{ name: "content-type", value: "application/json" }],
    body: body.buffer,
  });

  const response = await fetchResource(DOCUMENT_URL, {
    headers: { accept: "application/json" },
  });

  expect(requests).toEqual([
    { url: DOCUMENT_URL, method: "GET", headers: [{ name: "accept", value: "application/json" }] },
  ]);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/json");
  expect(await response.text()).toBe('{"client_id":"x"}');
});

test("a not-modified answer reaches the CIMD plugin without a body", async () => {
  const { fetchResource } = fetchAnswering({
    kind: "response",
    status: 304,
    headers: [{ name: "etag", value: '"v1"' }],
    body: null,
  });

  const response = await fetchResource(DOCUMENT_URL, { headers: { "if-none-match": '"v1"' } });

  expect(response.status).toBe(304);
  expect(response.body).toBeNull();
});

test("a transport failure reaches the CIMD plugin as an error with its code, so it can tell transient failures apart", async () => {
  const { fetchResource } = fetchAnswering({
    kind: "error",
    message: "getaddrinfo EAI_AGAIN client.example",
    code: "EAI_AGAIN",
  });

  await expect(fetchResource(DOCUMENT_URL)).rejects.toMatchObject({
    message: "getaddrinfo EAI_AGAIN client.example",
    code: "EAI_AGAIN",
  });
});

test("only reads are sent to the action", async () => {
  const { fetchResource, requests } = fetchAnswering({
    kind: "error",
    message: "unreachable",
    code: null,
  });

  await expect(fetchResource(DOCUMENT_URL, { method: "POST" })).rejects.toThrow("POST");
  expect(requests).toEqual([]);
});

test("the CIMD plugin's timeout ends the wait even while the action is still queued", async () => {
  const fetchResource = createClientMetadataFetch(() => new Promise(() => {}));
  const controller = new AbortController();
  const pending = fetchResource(DOCUMENT_URL, { signal: controller.signal });

  controller.abort(new Error("timed out"));

  await expect(pending).rejects.toThrow("timed out");
});

test("an already-aborted fetch never reaches the action", async () => {
  const { fetchResource, requests } = fetchAnswering({ kind: "error", message: "x", code: null });

  await expect(fetchResource(DOCUMENT_URL, { signal: AbortSignal.abort() })).rejects.toThrow(
    "aborted",
  );
  expect(requests).toEqual([]);
});

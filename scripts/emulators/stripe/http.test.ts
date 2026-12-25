import { it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { HttpServerRequest } from "effect/http";
import { expect, test } from "vite-plus/test";
import { parseRequest, parseRequestUrl } from "./http.ts";

function parsePost(body: string, contentType: string) {
  const url = new URL("http://127.0.0.1/v1/customers?limit=3");

  const request = HttpServerRequest.fromWeb(
    new Request(url, { method: "POST", headers: { "content-type": contentType }, body }),
  );

  return Effect.result(parseRequest(request, url, url.origin));
}

it.effect("parseRequest returns a JSON object body and bracketed query", () =>
  Effect.gen(function* () {
    const result = yield* parsePost('{"name":"Ada"}', "application/json");

    expect(Result.isSuccess(result) ? result.success : undefined).toMatchObject({
      query: { limit: "3" },
      body: { name: "Ada" },
    });
  }),
);

it.effect("parseRequest parses form bodies with bracketed keys", () =>
  Effect.gen(function* () {
    const result = yield* parsePost("metadata[order]=7", "application/x-www-form-urlencoded");

    expect(Result.isSuccess(result) ? result.success : undefined).toMatchObject({
      body: { metadata: { order: "7" } },
    });
  }),
);

it.effect("parseRequest fails with JsonBodyNotObject for a JSON array", () =>
  Effect.gen(function* () {
    const result = yield* parsePost("[1]", "application/json");

    expect(Result.getOrThrow(Result.flip(result))).toMatchObject({ reason: "JsonBodyNotObject" });
  }),
);

test("parseRequestUrl fails with InvalidUrl for a request target that is not a URL", () => {
  expect(Result.getOrThrow(Result.flip(parseRequestUrl("//", "http://127.0.0.1")))).toMatchObject({
    operation: "parseRequestUrl",
    reason: "InvalidUrl",
  });
});

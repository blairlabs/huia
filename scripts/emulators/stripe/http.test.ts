import { connect } from "node:net";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { Predicate, Result } from "effect";
import { shouldNeverHappen } from "../../../shared/defects.ts";
import { afterEach, expect, test } from "vite-plus/test";
import { BadRequestError, badRequestReply, parseRequest, parseRequestUrl } from "./http.ts";
import type { EmulatorRequest } from "./http.ts";

const servers: Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function parseOverHttp(
  send: (port: number) => Promise<void>,
): Promise<Result.Result<EmulatorRequest, BadRequestError>> {
  let outcome: Promise<Result.Result<EmulatorRequest, BadRequestError>> | undefined;

  const server = createServer((req, res) => {
    const origin = "http://127.0.0.1";
    const url = parseRequestUrl(req, origin);

    outcome = Result.isFailure(url)
      ? Promise.resolve(Result.fail(url.failure))
      : parseRequest(req, url.success, origin);
    void outcome.then(() => res.end("ok"));
  });

  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await send(Predicate.isObject(address) && Predicate.isNumber(address.port) ? address.port : 0);

  return await (outcome ?? shouldNeverHappen("The test server never received the request"));
}

function post(body: string, contentType: string) {
  return async (port: number) => {
    await fetch(`http://127.0.0.1:${port}/v1/customers?limit=3`, {
      method: "POST",
      headers: { "content-type": contentType },
      body,
    });
  };
}

test("parseRequest returns a JSON object body and bracketed query", async () => {
  const result = await parseOverHttp(post('{"name":"Ada"}', "application/json"));

  expect(Result.isSuccess(result) ? result.success : undefined).toMatchObject({
    method: "POST",
    path: "/v1/customers",
    query: { limit: "3" },
    body: { name: "Ada" },
  });
});

test("parseRequest parses form bodies with bracketed keys", async () => {
  const result = await parseOverHttp(
    post("metadata[order]=7", "application/x-www-form-urlencoded"),
  );

  expect(Result.isSuccess(result) ? result.success : undefined).toMatchObject({
    body: { metadata: { order: "7" } },
  });
});

test("parseRequest fails with InvalidJsonBody for malformed JSON", async () => {
  const result = await parseOverHttp(post("{nope", "application/json"));
  const failure = Result.getOrThrow(Result.flip(result));

  expect(failure).toBeInstanceOf(BadRequestError);
  expect(failure).toMatchObject({ operation: "parseRequest", reason: "InvalidJsonBody" });
  expect(failure.cause).toBeDefined();
});

test("parseRequest fails with JsonBodyNotObject for a JSON array", async () => {
  const result = await parseOverHttp(post("[1]", "application/json"));

  expect(Result.getOrThrow(Result.flip(result))).toMatchObject({ reason: "JsonBodyNotObject" });
});

test("parseRequestUrl fails with InvalidUrl for a request target that is not a URL", async () => {
  const result = await parseOverHttp(
    (port) =>
      new Promise<void>((resolve) => {
        const socket = connect(port, "127.0.0.1", () => {
          socket.write("GET // HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
        });

        socket.on("close", () => resolve());
        socket.resume();
      }),
  );

  expect(Result.getOrThrow(Result.flip(result))).toMatchObject({
    operation: "parseRequestUrl",
    reason: "InvalidUrl",
  });
});

test("badRequestReply is a Stripe invalid_request_error with status 400", () => {
  const error = new BadRequestError({
    operation: "parseRequest",
    reason: "InvalidJsonBody",
    message: "Invalid JSON request body. Send a valid JSON object.",
  });

  expect(badRequestReply(error)).toEqual({
    kind: "json",
    status: 400,
    body: {
      error: {
        type: "invalid_request_error",
        message: "Invalid JSON request body. Send a valid JSON object.",
      },
    },
  });
});

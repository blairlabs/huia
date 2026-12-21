import { createServer } from "node:http";
import type { Server } from "node:http";
import { Effect, Redacted, Result } from "effect";
import { afterEach, expect, test } from "vite-plus/test";
import { z } from "zod";
import { outboundHttpClientLayer } from "../../convex/lib/outboundHttp.ts";
import { ConvexActionError, HttpRequestError } from "./errors.ts";
import type { JsonValue } from "../../shared/json.ts";
import { runAdminAction } from "./convex.ts";

const servers: Server[] = [];

async function convexReturning(body: JsonValue): Promise<string> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(body));
  });

  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  return `http://127.0.0.1:${z.object({ port: z.number() }).parse(server.address()).port}`;
}

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

const call = (cloudUrl: string) =>
  Effect.runPromise(
    Effect.result(
      runAdminAction(cloudUrl, Redacted.make("prod:key"), "setup:createAdmin", {}),
    ).pipe(Effect.provide(outboundHttpClientLayer)),
  );

test("a successful action returns nothing", async () => {
  const result = await call(await convexReturning({ status: "success" }));

  expect(Result.isSuccess(result)).toBe(true);
});

test("a message Convex returns for the user comes back as a rejection carrying that message", async () => {
  const result = await call(
    await convexReturning({
      status: "error",
      errorMessage: "Server Error",
      errorData: "That email already has an account.",
    }),
  );

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(ConvexActionError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "Rejected",
    message: "That email already has an account.",
  });
});

test("an error with no user message is a failure, not a rejection", async () => {
  const result = await call(
    await convexReturning({ status: "error", errorMessage: "Uncaught TypeError", errorData: null }),
  );

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "Failed",
    message:
      "Uncaught TypeError. Check the Convex logs for setup:createAdmin, then run the command again.",
  });
});

test("an answer in an unknown shape names the status and the function", async () => {
  const result = await call(await convexReturning({ unexpected: true }));

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnexpectedResponse",
    functionPath: "setup:createAdmin",
  });
});

test("a saved URL that is not a URL is reported before any request", async () => {
  const result = await call("not a url");

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "InvalidUrl" });
});

test("a Convex that cannot be reached is a network failure", async () => {
  const url = await convexReturning({});
  const [server] = servers.splice(0);
  await new Promise((resolve) => {
    server?.close(resolve);
  });

  const result = await call(url);

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(HttpRequestError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "Unreachable" });
});

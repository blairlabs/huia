import { createServer } from "node:http";
import type { Server } from "node:http";
import { Cause, Effect, Exit, Result } from "effect";
import { HttpClientRequest } from "effect/http";
import type { HttpClient } from "effect/http";
import { afterEach, expect, test } from "vite-plus/test";
import { z } from "zod";
import { outboundHttpClientLayer } from "../../convex/lib/outboundHttp.ts";
import { HttpRequestError } from "./errors.ts";
import { answerRequests, bunConnectionRefused } from "./http-test-helper.ts";
import { fetchJson, fetchStatus } from "./http.ts";

const servers: Server[] = [];

function sending<A, E>(program: Effect.Effect<A, E, HttpClient.HttpClient>) {
  return Effect.runPromise(Effect.result(program).pipe(Effect.provide(outboundHttpClientLayer)));
}

async function serve(respond: (status: { code: number; body: string }) => void): Promise<string> {
  const reply = { code: 200, body: "{}" };
  respond(reply);

  const server = createServer((_request, response) => {
    response.writeHead(reply.code, { "Content-Type": "application/json" });
    response.end(reply.body);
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

test("a JSON answer comes back with its status and parsed body whatever the status", async () => {
  const url = await serve((reply) => {
    reply.code = 404;
    reply.body = JSON.stringify({ error: "missing" });
  });

  const result = await sending(fetchJson(HttpClientRequest.get(url)));

  expect(Result.getOrThrow(result)).toMatchObject({
    status: 404,
    ok: false,
    body: { error: "missing" },
  });
});

test("a successful answer that is not JSON reports the status and the host", async () => {
  const url = await serve((reply) => {
    reply.code = 200;
    reply.body = "<html>captive portal</html>";
  });

  const result = await sending(fetchJson(HttpClientRequest.get(url)));

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(HttpRequestError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "InvalidJson",
    status: 200,
    host: new URL(url).host,
  });
});

test("an error status keeps its status when the body is not JSON", async () => {
  const url = await serve((reply) => {
    reply.code = 502;
    reply.body = "<html>bad gateway</html>";
  });

  const result = await sending(fetchJson(HttpClientRequest.get(url)));

  expect(Result.getOrThrow(result)).toMatchObject({ status: 502, ok: false, body: undefined });
});

test("a host that refuses the connection is reported as unreachable", async () => {
  const url = await serve(() => undefined);
  const [server] = servers.splice(0);
  await new Promise((resolve) => {
    server?.close(resolve);
  });

  const result = await sending(fetchJson(HttpClientRequest.get(url)));

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "Unreachable",
    status: null,
  });
});

test("a connection refused under Bun, whose error has a code and no cause, is unreachable", async () => {
  const { layer } = answerRequests(() => {
    throw bunConnectionRefused();
  });

  const failure = await Effect.runPromise(
    Effect.flip(fetchJson(HttpClientRequest.get("https://example.org/"))).pipe(
      Effect.provide(layer),
    ),
  );

  expect(failure).toMatchObject({
    reason: "Unreachable",
    host: "example.org",
    cause: { code: "ECONNREFUSED" },
  });
});

test("a connection that drops while the body is read is unreachable and keeps the status", async () => {
  const { layer } = answerRequests(
    () =>
      new Response(
        new ReadableStream({
          start: (controller) => {
            controller.error(new TypeError("terminated"));
          },
        }),
      ),
  );

  const failure = await Effect.runPromise(
    Effect.flip(fetchJson(HttpClientRequest.get("https://example.org/"))).pipe(
      Effect.provide(layer),
    ),
  );

  expect(failure).toMatchObject({ reason: "Unreachable", status: 200 });
});

test("a body over the cap is reported as too large", async () => {
  const { layer } = answerRequests(() => new Response(new Uint8Array(8 * 1024 * 1024 + 1)));

  const failure = await Effect.runPromise(
    Effect.flip(fetchJson(HttpClientRequest.get("https://example.org/"))).pipe(
      Effect.provide(layer),
    ),
  );

  expect(failure).toMatchObject({ reason: "TooLarge", status: 200 });
});

test("a body that is not JSON is never quoted in the failure, because it can hold a token", async () => {
  const { layer } = answerRequests(() => new Response("ghs_s3cret"));

  const exit = await Effect.runPromiseExit(
    fetchJson(HttpClientRequest.get("https://example.org/")).pipe(Effect.provide(layer)),
  );

  const cause = Exit.isFailure(exit) ? exit.cause : Cause.empty;

  expect(Cause.pretty(cause)).toContain("not JSON");
  expect(Cause.pretty(cause)).not.toContain("s3cret");
});

test("a URL that is not HTTP is a defect, not an unreachable host", async () => {
  const { layer, sent } = answerRequests(() => Response.json({}));

  const exit = await Effect.runPromiseExit(
    fetchJson(HttpClientRequest.get("ftp://example.org/")).pipe(Effect.provide(layer)),
  );

  expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
  expect(sent).toEqual([]);
});

test("a malformed request is a defect that names the host and method but never the secret", async () => {
  const { layer, sent } = answerRequests(() => Response.json({}));

  const request = HttpClientRequest.post("http://127.0.0.1:9").pipe(
    HttpClientRequest.bearerToken("s3cret-token\nwith-newline"),
  );

  const exit = await Effect.runPromiseExit(fetchJson(request).pipe(Effect.provide(layer)));
  const cause = Exit.isFailure(exit) ? exit.cause : Cause.empty;

  expect(Cause.hasDies(cause)).toBe(true);
  expect(Cause.pretty(cause)).toContain("The POST request to 127.0.0.1:9 could not be built.");
  expect(Cause.pretty(cause)).not.toContain("s3cret");
  expect(sent).toEqual([]);
});

test("a status probe reports the status without needing a body", async () => {
  const url = await serve((reply) => {
    reply.code = 503;
    reply.body = "not json at all";
  });

  const result = await sending(fetchStatus(new URL(url)));

  expect(Result.getOrThrow(result)).toEqual({ status: 503, ok: false });
});

test("a status probe of a host that refuses the connection is unreachable", async () => {
  const url = await serve(() => undefined);
  const [server] = servers.splice(0);
  await new Promise((resolve) => {
    server?.close(resolve);
  });

  const result = await sending(fetchStatus(new URL(url)));

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    operation: "fetchStatus",
    reason: "Unreachable",
  });
});

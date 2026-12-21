import { createServer } from "node:http";
import type { Server } from "node:http";
import { Effect, Result } from "effect";
import { afterEach, expect, test } from "vite-plus/test";
import { z } from "zod";
import { HttpRequestError } from "./errors.ts";
import { fetchJson, fetchStatus } from "./http.ts";

const servers: Server[] = [];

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

  const result = await fetchJson(url, {});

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

  const result = await fetchJson(url, {});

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

  const result = await fetchJson(url, {});

  expect(Result.getOrThrow(result)).toMatchObject({ status: 502, ok: false, body: undefined });
});

test("a host that refuses the connection is reported as unreachable", async () => {
  const url = await serve(() => undefined);
  const [server] = servers.splice(0);
  await new Promise((resolve) => {
    server?.close(resolve);
  });

  const result = await fetchJson(url, {});

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "Unreachable",
    status: null,
  });
});

test("a malformed request is a defect that names the host and method but never the secret", async () => {
  const secret = "s3cret-token\nwith-newline";

  const failure = await fetchJson("http://127.0.0.1:9", {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}` },
  }).then(
    () => undefined,
    (cause: unknown) => cause,
  );

  expect(failure).toBeInstanceOf(Error);
  expect(failure instanceof Error && failure.message).not.toContain("s3cret");
  expect(failure instanceof Error && failure.message).toBe(
    "The POST request to 127.0.0.1:9 could not be built.",
  );
  expect(failure instanceof Error && failure.cause).toBeInstanceOf(TypeError);
});

test("a status probe reports the status without needing a body", async () => {
  const url = await serve((reply) => {
    reply.code = 503;
    reply.body = "not json at all";
  });

  const result = await Effect.runPromise(Effect.result(fetchStatus(url, {})));

  expect(Result.getOrThrow(result)).toEqual({ status: 503, ok: false });
});

test("a status probe of a host that refuses the connection is unreachable", async () => {
  const url = await serve(() => undefined);
  const [server] = servers.splice(0);
  await new Promise((resolve) => {
    server?.close(resolve);
  });

  const result = await Effect.runPromise(Effect.result(fetchStatus(url, {})));

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    operation: "fetchStatus",
    reason: "Unreachable",
  });
});

import { createServer } from "node:http";
import type { Server } from "node:http";
import { expect, it } from "@effect/vitest";
import { Cause, Effect, Exit } from "effect";
import { HttpClientRequest } from "effect/http";
import { z } from "zod";
import { outboundHttpClientLayer } from "../../convex/lib/outboundHttp.ts";
import { HttpRequestError } from "./errors.ts";
import { answerRequests, bunConnectionRefused } from "./http-test-helper.ts";
import { fetchJson, fetchStatus } from "./http.ts";

/** Serves the reply `respond` sets up until the scope closes, and returns the server's URL. */
function serve(respond: (reply: { code: number; body: string }) => void) {
  const reply = { code: 200, body: "{}" };
  respond(reply);

  const listening = Effect.callback<Server>((resume) => {
    const server = createServer((_request, response) => {
      response.writeHead(reply.code, { "Content-Type": "application/json" });
      response.end(reply.body);
    });

    server.listen(0, "127.0.0.1", () => resume(Effect.succeed(server)));
  });

  return Effect.acquireRelease(listening, closeServer).pipe(
    Effect.map(
      (server) => `http://127.0.0.1:${z.object({ port: z.number() }).parse(server.address()).port}`,
    ),
  );
}

function closeServer(server: Server) {
  return Effect.callback<void>((resume) => {
    server.close(() => resume(Effect.void));
    server.closeAllConnections();
  });
}

/** The URL of a server that has already closed, so connecting to it is refused. */
const refusingUrl = Effect.scoped(serve(() => undefined));

it.effect("a JSON answer comes back with its status and parsed body whatever the status", () =>
  Effect.gen(function* () {
    const url = yield* serve((reply) => {
      reply.code = 404;
      reply.body = JSON.stringify({ error: "missing" });
    });

    const result = yield* fetchJson(HttpClientRequest.get(url)).pipe(
      Effect.provide(outboundHttpClientLayer),
    );

    expect(result).toMatchObject({
      status: 404,
      ok: false,
      body: { error: "missing" },
    });
  }),
);

it.effect("a successful answer that is not JSON reports the status and the host", () =>
  Effect.gen(function* () {
    const url = yield* serve((reply) => {
      reply.code = 200;
      reply.body = "<html>captive portal</html>";
    });

    const failure = yield* Effect.flip(fetchJson(HttpClientRequest.get(url))).pipe(
      Effect.provide(outboundHttpClientLayer),
    );

    expect(failure).toBeInstanceOf(HttpRequestError);
    expect(failure).toMatchObject({
      reason: "InvalidJson",
      status: 200,
      host: new URL(url).host,
    });
  }),
);

it.effect("an error status keeps its status when the body is not JSON", () =>
  Effect.gen(function* () {
    const url = yield* serve((reply) => {
      reply.code = 502;
      reply.body = "<html>bad gateway</html>";
    });

    const result = yield* fetchJson(HttpClientRequest.get(url)).pipe(
      Effect.provide(outboundHttpClientLayer),
    );

    expect(result).toMatchObject({ status: 502, ok: false, body: undefined });
  }),
);

it.effect("a host that refuses the connection is reported as unreachable", () =>
  Effect.gen(function* () {
    const url = yield* refusingUrl;

    const failure = yield* Effect.flip(fetchJson(HttpClientRequest.get(url))).pipe(
      Effect.provide(outboundHttpClientLayer),
    );

    expect(failure).toMatchObject({
      reason: "Unreachable",
      status: null,
    });
  }),
);

it.effect(
  "a connection refused under Bun, whose error has a code and no cause, is unreachable",
  () =>
    Effect.gen(function* () {
      const { layer } = answerRequests(() => {
        throw bunConnectionRefused();
      });

      const failure = yield* Effect.flip(
        fetchJson(HttpClientRequest.get("https://example.org/")),
      ).pipe(Effect.provide(layer));

      expect(failure).toMatchObject({
        reason: "Unreachable",
        host: "example.org",
        cause: { code: "ECONNREFUSED" },
      });
    }),
);

it.effect(
  "a connection that drops while the body is read is unreachable and keeps the status",
  () =>
    Effect.gen(function* () {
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

      const failure = yield* Effect.flip(
        fetchJson(HttpClientRequest.get("https://example.org/")),
      ).pipe(Effect.provide(layer));

      expect(failure).toMatchObject({ reason: "Unreachable", status: 200 });
    }),
);

it.effect("a body over the cap is reported as too large", () =>
  Effect.gen(function* () {
    const { layer } = answerRequests(() => new Response(new Uint8Array(8 * 1024 * 1024 + 1)));

    const failure = yield* Effect.flip(
      fetchJson(HttpClientRequest.get("https://example.org/")),
    ).pipe(Effect.provide(layer));

    expect(failure).toMatchObject({ reason: "TooLarge", status: 200 });
  }),
);

it.effect(
  "a body that is not JSON is never quoted in the failure, because it can hold a token",
  () =>
    Effect.gen(function* () {
      const { layer } = answerRequests(() => new Response("ghs_s3cret"));

      const exit = yield* Effect.exit(
        fetchJson(HttpClientRequest.get("https://example.org/")),
      ).pipe(Effect.provide(layer));

      const cause = Exit.isFailure(exit) ? exit.cause : Cause.empty;

      expect(Cause.pretty(cause)).toContain("not JSON");
      expect(Cause.pretty(cause)).not.toContain("s3cret");
    }),
);

it.effect("a URL that is not HTTP is a defect, not an unreachable host", () =>
  Effect.gen(function* () {
    const { layer, sent } = answerRequests(() => Response.json({}));

    const exit = yield* Effect.exit(fetchJson(HttpClientRequest.get("ftp://example.org/"))).pipe(
      Effect.provide(layer),
    );

    expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
    expect(sent).toEqual([]);
  }),
);

it.effect(
  "a malformed request is a defect that names the host and method but never the secret",
  () =>
    Effect.gen(function* () {
      const { layer, sent } = answerRequests(() => Response.json({}));

      const request = HttpClientRequest.post("http://127.0.0.1:9").pipe(
        HttpClientRequest.bearerToken("s3cret-token\nwith-newline"),
      );

      const exit = yield* Effect.exit(fetchJson(request)).pipe(Effect.provide(layer));
      const cause = Exit.isFailure(exit) ? exit.cause : Cause.empty;

      expect(Cause.hasDies(cause)).toBe(true);
      expect(Cause.pretty(cause)).toContain("The POST request to 127.0.0.1:9 could not be built.");
      expect(Cause.pretty(cause)).not.toContain("s3cret");
      expect(sent).toEqual([]);
    }),
);

it.effect("a status probe reports the status without needing a body", () =>
  Effect.gen(function* () {
    const url = yield* serve((reply) => {
      reply.code = 503;
      reply.body = "not json at all";
    });

    const result = yield* fetchStatus(new URL(url)).pipe(Effect.provide(outboundHttpClientLayer));

    expect(result).toEqual({ status: 503, ok: false });
  }),
);

it.effect("a status probe of a host that refuses the connection is unreachable", () =>
  Effect.gen(function* () {
    const url = yield* refusingUrl;

    const failure = yield* Effect.flip(fetchStatus(new URL(url))).pipe(
      Effect.provide(outboundHttpClientLayer),
    );

    expect(failure).toMatchObject({
      operation: "fetchStatus",
      reason: "Unreachable",
    });
  }),
);

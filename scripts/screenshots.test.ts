import { createServer } from "node:http";
import type { Server } from "node:http";
import { layer } from "@effect/vitest";
import { Cause, Effect, Exit, Predicate } from "effect";
import { FetchHttpClient } from "effect/http";
import { afterEach, expect } from "vite-plus/test";
import { answers } from "./screenshots.ts";

const servers: Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

function ask(url: string) {
  return Effect.exit(answers(url));
}

function listen(status: number): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer((_req, res) => res.writeHead(status).end());
    servers.push(server);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(Predicate.isObject(address) && Predicate.isNumber(address.port) ? address.port : 0);
    });
  });
}

layer(FetchHttpClient.layer, { excludeTestServices: true })((it) => {
  it.effect("a server that answers with a success status is answering", () =>
    Effect.gen(function* () {
      expect(yield* ask(`http://127.0.0.1:${yield* Effect.promise(() => listen(200))}/`)).toEqual(
        Exit.succeed(true),
      );
    }),
  );

  it.effect("a server that answers with an error status is not ready", () =>
    Effect.gen(function* () {
      expect(yield* ask(`http://127.0.0.1:${yield* Effect.promise(() => listen(503))}/`)).toEqual(
        Exit.succeed(false),
      );
    }),
  );

  it.effect("a port nobody listens on is not answering", () =>
    Effect.gen(function* () {
      const port = yield* Effect.promise(() => listen(200));
      servers.pop()?.close();

      expect(yield* ask(`http://127.0.0.1:${port}/`)).toEqual(Exit.succeed(false));
    }),
  );

  it.effect("a URL that cannot be parsed is a defect, not a missing server", () =>
    Effect.gen(function* () {
      const exit = yield* ask("http://127.0.0.1:99999/");

      expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
    }),
  );
});

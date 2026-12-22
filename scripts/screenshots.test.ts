import { createServer } from "node:http";
import type { Server } from "node:http";
import { Cause, Effect, Exit, Predicate } from "effect";
import { FetchHttpClient } from "effect/http";
import { afterEach, expect, test } from "vite-plus/test";
import { answers } from "./screenshots.ts";

const servers: Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

function ask(url: string) {
  return Effect.runPromiseExit(answers(url).pipe(Effect.provide(FetchHttpClient.layer)));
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

test("a server that answers with a success status is answering", async () => {
  expect(await ask(`http://127.0.0.1:${await listen(200)}/`)).toEqual(Exit.succeed(true));
});

test("a server that answers with an error status is not ready", async () => {
  expect(await ask(`http://127.0.0.1:${await listen(503)}/`)).toEqual(Exit.succeed(false));
});

test("a port nobody listens on is not answering", async () => {
  const port = await listen(200);
  servers.pop()?.close();

  expect(await ask(`http://127.0.0.1:${port}/`)).toEqual(Exit.succeed(false));
});

test("a URL that cannot be parsed is a defect, not a missing server", async () => {
  const exit = await ask("http://127.0.0.1:99999/");

  expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
});

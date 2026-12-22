import path from "node:path";
import { Effect, Fiber, Layer, Result } from "effect";
import type { Duration } from "effect";
import { TestClock, TestConsole, TestTerminal } from "effect/testing";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { DnsLookupError, StartupTimeoutError } from "../errors.ts";
import { emptyDirectory, filesLayer, tempDirectory, writeFile } from "../files-test-helper.ts";
import { answerRequests, bunConnectionRefused } from "../http-test-helper.ts";

const root = await tempDirectory("huia-start-");

vi.stubEnv("HUIA_ROOT", root);

const { dockerTestLayer } = await import("../docker.ts");

const { addressesOf, startStep } = await import("./start.ts");

beforeEach(async () => {
  await emptyDirectory(root);
  await writeFile(path.join(root, "release"), "v1.0.0\n");
  await writeFile(
    path.join(root, ".env"),
    [
      "HUIA_APP_URL=https://events.example.org",
      "HUIA_SITE=cloudflared",
      "CONVEX_URL=https://test.convex.cloud",
      "CONVEX_SITE_URL=https://test.convex.site",
      "AUTH_PROXY_SECRET=secret",
    ].join("\n"),
  );
});

/** Runs `startStep`, moving the clock on by `elapsed` once the site has been asked for its health. */
async function starting(health: (attempt: number) => Response, elapsed: Duration.Input) {
  const http = answerRequests(() => health(http.sent.length));

  const outcome = await Effect.runPromise(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(Effect.result(startStep));

      while (http.sent.length === 0) yield* TestClock.withLive(Effect.sleep("1 millis"));

      yield* TestClock.adjust(elapsed);

      return yield* Fiber.join(fiber);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          TestClock.layer(),
          TestConsole.layer,
          TestTerminal.layer(),
          filesLayer,
          dockerTestLayer,
          http.layer,
        ),
      ),
    ),
  );

  return { outcome, urls: http.sent.map(({ url }) => url) };
}

function failingWith(code: string) {
  return () => Promise.reject(Object.assign(new Error(`queryA ${code} example.org`), { code }));
}

test("a name with addresses returns them", async () => {
  const result = await addressesOf("example.org", () => Promise.resolve(["203.0.113.5"]));

  expect(Result.getOrThrow(result)).toEqual(["203.0.113.5"]);
});

test("a name that does not exist or has no A record is an empty list", async () => {
  expect(Result.getOrThrow(await addressesOf("example.org", failingWith("ENOTFOUND")))).toEqual([]);
  expect(Result.getOrThrow(await addressesOf("example.org", failingWith("ENODATA")))).toEqual([]);
});

test.each(["ETIMEOUT", "ECONNREFUSED", "ESERVFAIL"])(
  "a resolver that fails with %s is reported instead of looking like no address",
  async (code) => {
    const result = await addressesOf("example.org", failingWith(code));

    expect(Result.isFailure(result) && result.failure).toBeInstanceOf(DnsLookupError);
    expect(Result.isFailure(result) && result.failure).toMatchObject({
      reason: "ResolverFailed",
      hostname: "example.org",
      code,
    });
  },
);

test("an error that is not a system error is a defect and still rejects", async () => {
  await expect(
    addressesOf("example.org", () => Promise.reject(new TypeError("bad argument"))),
  ).rejects.toThrow("bad argument");
});

test("start asks for the site's health every five seconds until it answers", async () => {
  const { outcome, urls } = await starting((attempt) => {
    if (attempt === 1) throw bunConnectionRefused();

    return new Response(null, { status: attempt === 2 ? 502 : 200 });
  }, "10 seconds");

  expect(Result.isSuccess(outcome)).toBe(true);
  expect(urls).toEqual(Array.from({ length: 3 }, () => "https://events.example.org/health"));
});

test("a site that never answers over HTTPS fails after five minutes", async () => {
  const { outcome } = await starting(() => new Response(null, { status: 502 }), "5 minutes");

  expect(Result.isFailure(outcome) && outcome.failure).toBeInstanceOf(StartupTimeoutError);
});

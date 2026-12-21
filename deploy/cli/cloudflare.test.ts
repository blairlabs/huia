import { Effect, Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { createTunnel } from "./cloudflare.ts";
import { CloudflareError, HttpRequestError } from "./errors.ts";

type Answer = { success: boolean; errors?: { message: string }[]; result?: unknown };

function cloudflareAnswering(routes: Record<string, Answer>) {
  vi.stubGlobal("fetch", (url: string, init: { method: string }) => {
    const path = new URL(url).pathname.replace("/client/v4", "");
    const answer = routes[`${init.method} ${path}`];

    if (!answer) throw new Error(`Unexpected request ${init.method} ${path}`);

    return Promise.resolve(Response.json(answer));
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const zone = { id: "z1", name: "example.org", account: { id: "a1" } };
const tunnel = { id: "t1", name: "huia-events.example.org" };

const provisioned = {
  "GET /zones": { success: true, result: [zone] },
  "GET /accounts/a1/cfd_tunnel": { success: true, result: [tunnel] },
  "PUT /accounts/a1/cfd_tunnel/t1/configurations": { success: true, result: {} },
  "GET /zones/z1/dns_records": { success: true, result: [] },
  "POST /zones/z1/dns_records": {
    success: true,
    result: { id: "r1", type: "CNAME", content: "t1.cfargotunnel.com" },
  },
  "GET /accounts/a1/cfd_tunnel/t1/token": { success: true, result: "tunnel-token" },
} satisfies Record<string, Answer>;

test("a token that can edit the zone provisions the tunnel and returns its token", async () => {
  cloudflareAnswering(provisioned);

  const result = await Effect.runPromise(
    Effect.result(createTunnel("api-token", "events.example.org")),
  );

  expect(Result.getOrThrow(result)).toBe("tunnel-token");
});

test("a request Cloudflare rejects carries Cloudflare's reason", async () => {
  cloudflareAnswering({
    "GET /zones": { success: false, errors: [{ message: "Invalid API Token" }], result: null },
  });

  const result = await Effect.runPromise(Effect.result(createTunnel("bad", "events.example.org")));

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(CloudflareError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "Rejected",
    subject: "GET /zones?name=events.example.org",
  });
  expect(Result.isFailure(result) && result.failure.message).toContain("Invalid API Token");
});

test("a token with unsendable characters is refused before any request and never printed", async () => {
  const token = "secret\0token";
  const sent = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", sent);

  const result = await Effect.runPromise(Effect.result(createTunnel(token, "events.example.org")));

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(CloudflareError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "InvalidToken" });
  expect(Result.isFailure(result) && result.failure.message).not.toContain("secret");
  expect(sent).not.toHaveBeenCalled();
});

test("a denied token is told to check its permissions, other rejections to try again", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      Response.json(
        { success: false, errors: [{ message: "Authentication error" }], result: null },
        { status: 403 },
      ),
    ),
  );

  const denied = await Effect.runPromise(
    Effect.result(createTunnel("api-token", "events.example.org")),
  );

  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      Response.json(
        { success: false, errors: [{ message: "Service unavailable" }], result: null },
        { status: 503 },
      ),
    ),
  );

  const unavailable = await Effect.runPromise(
    Effect.result(createTunnel("api-token", "events.example.org")),
  );

  expect(Result.isFailure(denied) && denied.failure.message).toContain("API token's permissions");
  expect(Result.isFailure(unavailable) && unavailable.failure.message).toContain(
    "Try again in a moment",
  );
  expect(Result.isFailure(unavailable) && unavailable.failure.message).not.toContain("permissions");
});

test("an error page that is not JSON reports its status as an unexpected response", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response("<html>bad gateway</html>", { status: 502 })),
  );

  const result = await Effect.runPromise(
    Effect.result(createTunnel("api-token", "events.example.org")),
  );

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnexpectedResponse",
  });
  expect(Result.isFailure(result) && result.failure.message).toContain("HTTP 502");
});

test("a hostname outside every zone the token can edit reports that no zone matches", async () => {
  cloudflareAnswering({ "GET /zones": { success: true, result: [] } });

  const result = await Effect.runPromise(
    Effect.result(createTunnel("api-token", "events.example.org")),
  );

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "NoZone",
    subject: "events.example.org",
  });
});

test("an existing non-CNAME record blocks the hostname and is named in the message", async () => {
  cloudflareAnswering({
    ...provisioned,
    "GET /zones/z1/dns_records": {
      success: true,
      result: [{ id: "r0", type: "A", content: "203.0.113.5" }],
    },
  });

  const result = await Effect.runPromise(
    Effect.result(createTunnel("api-token", "events.example.org")),
  );

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "BlockingRecord" });
  expect(Result.isFailure(result) && result.failure.message).toContain("already has a A record");
});

test("an answer in an unknown shape is an unexpected response, not a rejection", async () => {
  cloudflareAnswering({ "GET /zones": { success: true, result: "not a list" } });

  const result = await Effect.runPromise(
    Effect.result(createTunnel("api-token", "events.example.org")),
  );

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnexpectedResponse",
  });
});

test("a Cloudflare that cannot be reached is a network failure", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.reject(new TypeError("fetch failed", { cause: new Error("ECONNREFUSED") })),
  );

  const result = await Effect.runPromise(
    Effect.result(createTunnel("api-token", "events.example.org")),
  );

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(HttpRequestError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "Unreachable",
    host: "api.cloudflare.com",
  });
});

import { Effect, Layer, Redacted, Result } from "effect";
import { expect, test } from "vite-plus/test";
import type { JsonValue } from "../../shared/json.ts";
import { Cloudflare, cloudflareLayerWithoutDependencies } from "./cloudflare.ts";
import { CloudflareError, HttpRequestError } from "./errors.ts";
import { answerRequests, bunConnectionRefused } from "./http-test-helper.ts";

type Answer = { success: boolean; errors?: { message: string }[]; result?: JsonValue };

type Http = ReturnType<typeof answerRequests>;

function cloudflareAnswering(routes: Record<string, Answer>): Http {
  return answerRequests(({ method, url }) => {
    const path = new URL(url).pathname.replace("/client/v4", "");
    const answer = routes[`${method} ${path}`];

    if (!answer) throw new Error(`Unexpected request ${method} ${path}`);

    return Response.json(answer);
  });
}

function createTunnel({ layer }: Http, token = "api-token") {
  return Effect.runPromise(
    Effect.result(
      Effect.flatMap(Cloudflare, (cloudflare) =>
        cloudflare.createTunnel(Redacted.make(token), "events.example.org"),
      ),
    ).pipe(Effect.provide(cloudflareLayerWithoutDependencies.pipe(Layer.provide(layer)))),
  );
}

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
  const http = cloudflareAnswering(provisioned);

  const result = await createTunnel(http);

  expect(Redacted.value(Result.getOrThrow(result))).toBe("tunnel-token");
  expect(http.sent.map(({ method, url }) => `${method} ${new URL(url).pathname}`)).toEqual(
    Object.keys(provisioned).map((route) => route.replace(" ", " /client/v4")),
  );
  expect(await http.sent[4]?.json()).toEqual({
    type: "CNAME",
    name: "events.example.org",
    content: "t1.cfargotunnel.com",
    proxied: true,
  });

  for (const { headers } of http.sent) {
    expect(headers.get("authorization")).toBe("Bearer api-token");
    expect(headers.get("traceparent")).toBeNull();
  }
});

test("a request Cloudflare rejects carries Cloudflare's reason", async () => {
  const http = cloudflareAnswering({
    "GET /zones": { success: false, errors: [{ message: "Invalid API Token" }], result: null },
  });

  const result = await createTunnel(http, "bad");

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(CloudflareError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "Rejected",
    subject: "GET /zones?name=events.example.org",
  });
  expect(Result.isFailure(result) && result.failure.message).toContain("Invalid API Token");
});

test("a token with unsendable characters is refused before any request and never printed", async () => {
  const token = "secret\0token";
  const http = cloudflareAnswering({});

  const result = await createTunnel(http, token);

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(CloudflareError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "InvalidToken" });
  expect(Result.isFailure(result) && result.failure.message).not.toContain("secret");
  expect(http.sent).toEqual([]);
});

test("a denied token is told to check its permissions, other rejections to try again", async () => {
  const forbidden = answerRequests(() =>
    Response.json(
      { success: false, errors: [{ message: "Authentication error" }], result: null },
      { status: 403 },
    ),
  );

  const denied = await createTunnel(forbidden);

  const failing = answerRequests(() =>
    Response.json(
      { success: false, errors: [{ message: "Service unavailable" }], result: null },
      { status: 503 },
    ),
  );

  const unavailable = await createTunnel(failing);

  expect(Result.isFailure(denied) && denied.failure.message).toContain("API token's permissions");
  expect(Result.isFailure(unavailable) && unavailable.failure.message).toContain(
    "Try again in a moment",
  );
  expect(Result.isFailure(unavailable) && unavailable.failure.message).not.toContain("permissions");
});

test("an error page that is not JSON reports its status as an unexpected response", async () => {
  const http = answerRequests(() => new Response("<html>bad gateway</html>", { status: 502 }));

  const result = await createTunnel(http);

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnexpectedResponse",
  });
  expect(Result.isFailure(result) && result.failure.message).toContain("HTTP 502");
});

test("a hostname outside every zone the token can edit reports that no zone matches", async () => {
  const http = cloudflareAnswering({ "GET /zones": { success: true, result: [] } });

  const result = await createTunnel(http);

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "NoZone",
    subject: "events.example.org",
  });
});

test("an existing non-CNAME record blocks the hostname and is named in the message", async () => {
  const http = cloudflareAnswering({
    ...provisioned,
    "GET /zones/z1/dns_records": {
      success: true,
      result: [{ id: "r0", type: "A", content: "203.0.113.5" }],
    },
  });

  const result = await createTunnel(http);

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "BlockingRecord" });
  expect(Result.isFailure(result) && result.failure.message).toContain("already has a A record");
});

test("an answer in an unknown shape is an unexpected response, not a rejection", async () => {
  const http = cloudflareAnswering({ "GET /zones": { success: true, result: "not a list" } });

  const result = await createTunnel(http);

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnexpectedResponse",
  });
});

test("a Cloudflare that cannot be reached is a network failure", async () => {
  const http = answerRequests(() => {
    throw bunConnectionRefused();
  });

  const result = await createTunnel(http);

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(HttpRequestError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "Unreachable",
    host: "api.cloudflare.com",
  });
});

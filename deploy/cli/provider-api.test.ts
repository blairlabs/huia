import { Effect, Layer, Redacted, Result } from "effect";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { HttpRequestError, ServiceApiError } from "./errors.ts";
import { answerRequests, bunConnectionRefused } from "./http-test-helper.ts";
import { ProviderApi, providerApiLayerWithoutDependencies } from "./provider-api.ts";
import type { ProviderRequest } from "./provider-api.ts";

type Http = ReturnType<typeof answerRequests>;

const refusal = z.object({ message: z.string() }).transform((body) => body.message);
const domains = z.object({ data: z.array(z.string()) });

function requesting<T>({ layer }: Http, request: ProviderRequest, schema: z.ZodType<T>) {
  return Effect.runPromise(
    Effect.result(Effect.flatMap(ProviderApi, (api) => api.request(request, schema, refusal))).pipe(
      Effect.provide(providerApiLayerWithoutDependencies.pipe(Layer.provide(layer))),
    ),
  );
}

function call(http: Http, key = "re_key") {
  return requesting(
    http,
    {
      provider: "Resend",
      key: Redacted.make(key),
      method: "GET",
      url: "https://api.resend.com/domains",
    },
    domains,
  );
}

function answering(response: Response): Http {
  return answerRequests(() => response);
}

const unreachable = answerRequests(() => {
  throw bunConnectionRefused();
});

test("a successful answer is parsed with the schema", async () => {
  const http = answering(Response.json({ data: ["mail.example.org"] }));

  expect(Result.getOrThrow(await call(http))).toEqual({ data: ["mail.example.org"] });
  expect(http.sent[0]?.headers.get("authorization")).toBe("Bearer re_key");
  expect(http.sent[0]?.headers.get("traceparent")).toBeNull();
});

test("a form body is sent URL-encoded with the request's own headers", async () => {
  const http = answering(Response.json({ id: "we_1", secret: "whsec_1" }));

  await createWebhook(http);

  const [request] = http.sent;

  expect(request?.headers.get("content-type")).toContain("application/x-www-form-urlencoded");
  expect(request?.headers.get("stripe-version")).toBe("2026-01-01");
  expect(await request?.text()).toBe(
    "enabled_events%5B%5D=charge.refunded&enabled_events%5B%5D=charge.dispute.created",
  );
});

test("a refusal of the key carries the provider's message and says to check the key", async () => {
  const result = await call(
    answering(Response.json({ message: "API key is invalid." }, { status: 401 })),
  );

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(ServiceApiError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    provider: "Resend",
    reason: "Rejected",
    status: 401,
    subject: "GET /domains",
    message:
      "API key is invalid. Check the Resend API key and its permissions, then run sudo huia setup email again.",
  });
});

test("an error page that is not JSON keeps its status and asks to try again", async () => {
  const result = await call(answering(new Response("<html>bad gateway</html>", { status: 502 })));

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "Rejected",
    status: 502,
    message: "Resend returned 502. Wait a moment, then run sudo huia setup email again.",
  });
});

test("a request the provider rejects as invalid says to fix it and run the step again, not to retry", async () => {
  const result = await call(
    answering(Response.json({ message: "The domain is invalid" }, { status: 422 })),
  );

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    status: 422,
    message:
      "The domain is invalid. Fix what Resend describes, then run sudo huia setup email again.",
  });
});

test("only rate limits and server errors are told to try again", async () => {
  const limited = await call(
    answering(Response.json({ message: "Too many requests" }, { status: 429 })),
  );

  const broken = await call(
    answering(Response.json({ message: "Internal error" }, { status: 500 })),
  );

  expect(Result.isFailure(limited) && limited.failure.message).toBe(
    "Too many requests. Wait a moment, then run sudo huia setup email again.",
  );
  expect(Result.isFailure(broken) && broken.failure.message).toBe(
    "Internal error. Wait a moment, then run sudo huia setup email again.",
  );
});

test("a successful answer in an unknown shape is an unexpected response", async () => {
  const result = await call(answering(Response.json({ unexpected: true })));

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnexpectedResponse",
    status: 200,
  });
});

test("a key with unsendable characters is refused before any request and never printed", async () => {
  const http = answering(Response.json({ data: [] }));

  const result = await call(http, "re_secret\0key");

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "InvalidKey" });
  expect(Result.isFailure(result) && result.failure.message).not.toContain("secret");
  expect(http.sent).toEqual([]);
});

test("a provider that cannot be reached is a network failure", async () => {
  const result = await call(unreachable);

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(HttpRequestError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "Unreachable",
    host: "api.resend.com",
  });
  expect(JSON.stringify(result)).not.toContain("re_key");
});

function createWebhook(http: Http) {
  return requesting(
    http,
    {
      provider: "Stripe",
      key: Redacted.make("rk_key"),
      method: "POST",
      url: "https://api.stripe.com/v1/webhook_endpoints",
      headers: { "Stripe-Version": "2026-01-01" },
      body: new URLSearchParams([
        ["enabled_events[]", "charge.refunded"],
        ["enabled_events[]", "charge.dispute.created"],
      ]),
    },
    z.object({ id: z.string(), secret: z.string() }),
  );
}

test("an uncertain Stripe webhook creation says to check Stripe before running setup again", async () => {
  const broken = await createWebhook(
    answering(Response.json({ message: "Internal error" }, { status: 500 })),
  );

  const unreadable = await createWebhook(answering(Response.json({ id: "we_1" })));

  const check =
    "Stripe may have created the webhook endpoint anyway. Check the webhook endpoints in Stripe for this deployment's URL, then run sudo huia setup stripe again.";

  expect(Result.isFailure(broken) && broken.failure.message).toBe(`Internal error. ${check}`);
  expect(Result.isFailure(unreadable) && unreadable.failure.message).toBe(
    `Stripe answered with something Huia does not understand. ${check}`,
  );
});

test("a Stripe webhook creation whose answer is lost says to check Stripe, keeping the network failure", async () => {
  const check =
    "Stripe may have created the webhook endpoint anyway. Check the webhook endpoints in Stripe for this deployment's URL, then run sudo huia setup stripe again.";

  const notJson = await createWebhook(answering(new Response("<html>ok</html>", { status: 200 })));

  const dropped = await createWebhook(unreachable);

  expect(Result.isFailure(notJson) && notJson.failure).toBeInstanceOf(HttpRequestError);
  expect(Result.isFailure(notJson) && notJson.failure).toMatchObject({
    reason: "InvalidJson",
    status: 200,
    message: `api.stripe.com answered with something that is not JSON (HTTP 200). ${check}`,
  });
  expect(Result.isFailure(dropped) && dropped.failure).toBeInstanceOf(HttpRequestError);
  expect(Result.isFailure(dropped) && dropped.failure).toMatchObject({
    reason: "Unreachable",
    status: null,
    message: `The connection to api.stripe.com failed before its answer arrived. ${check}`,
  });
});

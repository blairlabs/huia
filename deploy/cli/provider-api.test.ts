import { Effect, Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { HttpRequestError, ServiceApiError } from "./errors.ts";
import { callProviderApi } from "./provider-api.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

const refusal = z.object({ message: z.string() }).transform((body) => body.message);
const domains = z.object({ data: z.array(z.string()) });

function call(key = "re_key") {
  return Effect.runPromise(
    Effect.result(
      callProviderApi(
        { provider: "Resend", key, method: "GET", url: "https://api.resend.com/domains" },
        domains,
        refusal,
      ),
    ),
  );
}

function answering(response: Response): void {
  vi.stubGlobal("fetch", () => Promise.resolve(response));
}

test("a successful answer is parsed with the schema", async () => {
  answering(Response.json({ data: ["mail.example.org"] }));

  expect(Result.getOrThrow(await call())).toEqual({ data: ["mail.example.org"] });
});

test("a refusal of the key carries the provider's message and says to check the key", async () => {
  answering(Response.json({ message: "API key is invalid." }, { status: 401 }));

  const result = await call();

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
  answering(new Response("<html>bad gateway</html>", { status: 502 }));

  const result = await call();

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "Rejected",
    status: 502,
    message: "Resend returned 502. Wait a moment, then run sudo huia setup email again.",
  });
});

test("a request the provider rejects as invalid says to fix it and run the step again, not to retry", async () => {
  answering(Response.json({ message: "The domain is invalid" }, { status: 422 }));

  const result = await call();

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    status: 422,
    message:
      "The domain is invalid. Fix what Resend describes, then run sudo huia setup email again.",
  });
});

test("only rate limits and server errors are told to try again", async () => {
  answering(Response.json({ message: "Too many requests" }, { status: 429 }));

  const limited = await call();

  answering(Response.json({ message: "Internal error" }, { status: 500 }));

  const broken = await call();

  expect(Result.isFailure(limited) && limited.failure.message).toBe(
    "Too many requests. Wait a moment, then run sudo huia setup email again.",
  );
  expect(Result.isFailure(broken) && broken.failure.message).toBe(
    "Internal error. Wait a moment, then run sudo huia setup email again.",
  );
});

test("a successful answer in an unknown shape is an unexpected response", async () => {
  answering(Response.json({ unexpected: true }));

  const result = await call();

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnexpectedResponse",
    status: 200,
  });
});

test("a key with unsendable characters is refused before any request and never printed", async () => {
  const sent = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", sent);

  const result = await call("re_secret\0key");

  expect(Result.isFailure(result) && result.failure).toMatchObject({ reason: "InvalidKey" });
  expect(Result.isFailure(result) && result.failure.message).not.toContain("secret");
  expect(sent).not.toHaveBeenCalled();
});

test("a provider that cannot be reached is a network failure", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.reject(new TypeError("fetch failed", { cause: new Error("ECONNREFUSED") })),
  );

  const result = await call();

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(HttpRequestError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "Unreachable",
    host: "api.resend.com",
  });
});

function createWebhook() {
  return Effect.runPromise(
    Effect.result(
      callProviderApi(
        {
          provider: "Stripe",
          key: "rk_key",
          method: "POST",
          url: "https://api.stripe.com/v1/webhook_endpoints",
        },
        z.object({ id: z.string(), secret: z.string() }),
        refusal,
      ),
    ),
  );
}

test("an uncertain Stripe webhook creation says to check Stripe before running setup again", async () => {
  answering(Response.json({ message: "Internal error" }, { status: 500 }));
  const broken = await createWebhook();

  answering(Response.json({ id: "we_1" }));
  const unreadable = await createWebhook();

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

  answering(new Response("<html>ok</html>", { status: 200 }));
  const notJson = await createWebhook();

  vi.stubGlobal("fetch", () =>
    Promise.reject(new TypeError("fetch failed", { cause: new Error("ECONNRESET") })),
  );
  const dropped = await createWebhook();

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

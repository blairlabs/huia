import type { Redacted } from "effect";
import { Context, Effect, Layer } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import type { HttpMethod } from "effect/http";
import type { z } from "zod";
import { outboundHttpClientLayer } from "../../convex/lib/outboundHttp.ts";
import type { JsonValue } from "../../shared/json.ts";
import { HttpRequestError, ServiceApiError } from "./errors.ts";
import { fetchJson, isHeaderSafeCredential } from "./http.ts";

/** Request to a third-party JSON API authenticated with a bearer key. */
export type ProviderRequest = {
  readonly provider: ServiceApiError["provider"];
  readonly key: Redacted.Redacted;
  readonly method: HttpMethod.HttpMethod;
  readonly url: string;
  readonly headers?: Record<string, string>;
  /** Sent as JSON, or as a form when it is `URLSearchParams`. */
  readonly body?: JsonValue | URLSearchParams;
};

function failure(
  { provider, method, url }: ProviderRequest,
  reason: ServiceApiError["reason"],
  status: number | null,
  message: string,
): ServiceApiError {
  return new ServiceApiError({
    operation: "request",
    provider,
    reason,
    subject: `${method} ${new URL(url).pathname}`,
    status,
    message,
  });
}

function rerunStep(provider: ServiceApiError["provider"]): string {
  return `run sudo huia setup ${provider === "Resend" ? "email" : "stripe"} again`;
}

function uncertainStripeCreate({ provider, method }: ProviderRequest): string {
  return provider === "Stripe" && method === "POST"
    ? "Stripe may have created the webhook endpoint anyway. Check the webhook endpoints in Stripe for this deployment's URL, then "
    : "";
}

function wayForward(request: ProviderRequest, status: number): string {
  const { provider } = request;

  if (status === 401 || status === 403) {
    return `Check the ${provider} API key and its permissions, then ${rerunStep(provider)}.`;
  }

  if (status === 429) return `Wait a moment, then ${rerunStep(provider)}.`;

  if (status >= 500) {
    return `${uncertainStripeCreate(request) || "Wait a moment, then "}${rerunStep(provider)}.`;
  }

  return `Fix what ${provider} describes, then ${rerunStep(provider)}.`;
}

const HTTP_OUTCOMES = {
  Unreachable: (host) => `The connection to ${host} failed before its answer arrived.`,
  InvalidJson: (host, status) =>
    `${host} answered with something that is not JSON (HTTP ${status}).`,
  TooLarge: (host, status) => `${host} answered with too much data (HTTP ${status}).`,
} as const satisfies Record<
  HttpRequestError["reason"],
  (host: string, status: number | null) => string
>;

/** Forwards a failed request, telling the user to check Stripe first when it may have created something. */
function failUncertain(request: ProviderRequest) {
  return (error: HttpRequestError): Effect.Effect<never, HttpRequestError> => {
    const uncertain = uncertainStripeCreate(request);

    if (!uncertain) return Effect.fail(error);

    const { operation, reason, host, status, cause } = error;
    const outcome = HTTP_OUTCOMES[reason](host, status);

    return Effect.fail(
      new HttpRequestError({
        operation,
        reason,
        host,
        status,
        message: `${outcome} ${uncertain}${rerunStep(request.provider)}.`,
        cause,
      }),
    );
  };
}

function toHttpRequest({ key, method, url, headers = {}, body }: ProviderRequest) {
  const request = HttpClientRequest.make(method)(url).pipe(
    HttpClientRequest.bearerToken(key),
    HttpClientRequest.setHeaders(headers),
  );

  if (body === undefined) return request;

  return body instanceof URLSearchParams
    ? HttpClientRequest.bodyUrlParams(request, body)
    : HttpClientRequest.bodyJsonUnsafe(request, body);
}

/** Third-party JSON APIs authenticated with a bearer key: Resend and Stripe. */
export interface IProviderApi {
  /**
   * Sends `request` and parses a 2xx JSON answer with `schema`, reading a refusal's message with `refusal`.
   *
   * @returns The parsed answer, `ServiceApiError` when the key cannot be sent, the provider refuses the request or the answer has an unexpected shape, or `HttpRequestError` when the provider cannot be reached or its answer is too large or a 2xx that is not JSON.
   */
  readonly request: <T>(
    request: ProviderRequest,
    schema: z.ZodType<T>,
    refusal: z.ZodType<string>,
  ) => Effect.Effect<T, ServiceApiError | HttpRequestError>;
}

/** Effect service wrapping the Resend and Stripe APIs for the deploy CLI. */
export class ProviderApi extends Context.Service<ProviderApi, IProviderApi>()("huia/ProviderApi") {}

/** Builds the `ProviderApi` service on `HttpClient`. */
export const makeProviderApi = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient;

  return ProviderApi.of({
    request: Effect.fn("ProviderApi.request")(function* <T>(
      request: ProviderRequest,
      schema: z.ZodType<T>,
      refusal: z.ZodType<string>,
    ) {
      const { provider, key } = request;

      if (!isHeaderSafeCredential(key)) {
        return yield* failure(
          request,
          "InvalidKey",
          null,
          `The ${provider} API key is empty or has characters that cannot be sent, such as spaces or symbols outside plain ASCII. Copy the key again from ${provider}, then ${rerunStep(provider)}.`,
        );
      }

      const { status, ok, body } = yield* fetchJson(toHttpRequest(request)).pipe(
        Effect.provideService(HttpClient.HttpClient, client),
        Effect.catchTag("HttpRequestError", failUncertain(request)),
      );

      if (!ok) {
        const detail = refusal.safeParse(body);

        const reason = detail.success
          ? detail.data.replace(/\.+$/, "")
          : `${provider} returned ${status}`;

        return yield* failure(
          request,
          "Rejected",
          status,
          `${reason}. ${wayForward(request, status)}`,
        );
      }

      const parsed = schema.safeParse(body);

      if (!parsed.success) {
        return yield* failure(
          request,
          "UnexpectedResponse",
          status,
          `${provider} answered with something Huia does not understand. ${uncertainStripeCreate(request) || "Wait a while, then "}${rerunStep(provider)}.`,
        );
      }

      return parsed.data;
    }),
  });
});

/** `ProviderApi` Layer built by `makeProviderApi`; it needs an `HttpClient`. */
export const providerApiLayerWithoutDependencies = Layer.effect(ProviderApi, makeProviderApi);

/** Production `ProviderApi` Layer on the outbound `HttpClient`. */
export const providerApiLayer = providerApiLayerWithoutDependencies.pipe(
  Layer.provide(outboundHttpClientLayer),
);

const testAnswers = new Map<string, JsonValue>([
  ["GET /domains", { data: [] }],
  ["POST /domains", { id: "test-domain", name: "mail.example.org", status: "verified" }],
  ["GET /v1/webhook_endpoints", { data: [] }],
  [
    "POST /v1/webhook_endpoints",
    {
      id: "we_test",
      url: "https://test.convex.site/stripe/webhook",
      status: "enabled",
      secret: "whsec_test",
    },
  ],
]);

/** `ProviderApi` Layer with no network, for new Resend and Stripe accounts: a domain added to Resend is verified at once, a webhook can be created in Stripe, and any other request is refused as not found. */
export const providerApiTestLayer = providerApiLayerWithoutDependencies.pipe(
  Layer.provide(
    Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request, url) => {
        const answer = testAnswers.get(`${request.method} ${url.pathname}`);

        return Effect.succeed(
          HttpClientResponse.fromWeb(
            request,
            answer === undefined
              ? Response.json(
                  { message: "Not found", error: { message: "Not found" } },
                  { status: 404 },
                )
              : Response.json(answer),
          ),
        );
      }),
    ),
  ),
);

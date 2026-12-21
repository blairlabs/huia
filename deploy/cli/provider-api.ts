/// <reference types="node" />
import { Result } from "effect";
import type { z } from "zod";
import { HttpRequestError, ServiceApiError } from "./errors.ts";
import { fetchJson, isHeaderSafeCredential } from "./http.ts";
import { liftAsyncResult } from "./lift.ts";

/** Request to a third-party JSON API authenticated with a bearer key. */
export type ProviderRequest = {
  readonly provider: ServiceApiError["provider"];
  readonly key: string;
  readonly method: string;
  readonly url: string;
  readonly headers?: Record<string, string>;
  readonly body?: string | URLSearchParams;
};

function failure(
  { provider, method, url }: ProviderRequest,
  reason: ServiceApiError["reason"],
  status: number | null,
  message: string,
): Result.Result<never, ServiceApiError> {
  return Result.fail(
    new ServiceApiError({
      operation: "request",
      provider,
      reason,
      subject: `${method} ${new URL(url).pathname}`,
      status,
      message,
    }),
  );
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

async function callProviderApiResult<T>(
  request: ProviderRequest,
  schema: z.ZodType<T>,
  refusal: z.ZodType<string>,
): Promise<Result.Result<T, ServiceApiError | HttpRequestError>> {
  const { provider, key, method, url, headers, body } = request;

  if (!isHeaderSafeCredential(key)) {
    return failure(
      request,
      "InvalidKey",
      null,
      `The ${provider} API key is empty or has characters that cannot be sent, such as spaces or symbols outside plain ASCII. Copy the key again from ${provider}, then ${rerunStep(provider)}.`,
    );
  }

  const response = await fetchJson(url, {
    method,
    headers: { Authorization: `Bearer ${key}`, ...headers },
    body,
  });

  if (Result.isFailure(response)) {
    const uncertain = uncertainStripeCreate(request);

    if (!uncertain) return Result.fail(response.failure);

    const { operation, reason, host, status, cause } = response.failure;

    const outcome =
      reason === "InvalidJson"
        ? `${host} answered with something that is not JSON (HTTP ${status}).`
        : `The connection to ${host} failed before its answer arrived.`;

    return Result.fail(
      new HttpRequestError({
        operation,
        reason,
        host,
        status,
        message: `${outcome} ${uncertain}${rerunStep(provider)}.`,
        cause,
      }),
    );
  }

  const { status, ok } = response.success;

  if (!ok) {
    const detail = refusal.safeParse(response.success.body);

    const reason = detail.success
      ? detail.data.replace(/\.+$/, "")
      : `${provider} returned ${status}`;

    return failure(request, "Rejected", status, `${reason}. ${wayForward(request, status)}`);
  }

  const parsed = schema.safeParse(response.success.body);

  return parsed.success
    ? Result.succeed(parsed.data)
    : failure(
        request,
        "UnexpectedResponse",
        status,
        `${provider} answered with something Huia does not understand. ${uncertainStripeCreate(request) || "Wait a while, then "}${rerunStep(provider)}.`,
      );
}

/**
 * Sends `request` and parses a 2xx JSON answer with `schema`, reading a refusal's message with `refusal`.
 *
 * @returns The parsed answer, `ServiceApiError` when the key cannot be sent, the provider refuses the request or the answer has an unexpected shape, or `HttpRequestError` when the provider cannot be reached or a 2xx answer is not JSON.
 */
export const callProviderApi = liftAsyncResult(callProviderApiResult);

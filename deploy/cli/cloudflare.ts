import { Context, Effect, Layer, Redacted } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import type { HttpMethod } from "effect/http";
import { z } from "zod";
import { outboundHttpClientLayer } from "../../convex/lib/outboundHttp.ts";
import type { JsonValue } from "../../shared/json.ts";
import { CloudflareError } from "./errors.ts";
import type { HttpRequestError } from "./errors.ts";
import { fetchJson, isHeaderSafeCredential } from "./http.ts";

const API = "https://api.cloudflare.com/client/v4";

const envelopeSchema = z.object({
  success: z.boolean(),
  errors: z.array(z.object({ message: z.string() })).default([]),
  result: z.unknown(),
});

function unexpected(subject: string, status: number | null): CloudflareError {
  return new CloudflareError({
    operation: "request",
    reason: "UnexpectedResponse",
    subject,
    message: `Cloudflare answered ${subject} with HTTP ${status} and something Huia does not understand. Run sudo huia setup site again later.`,
  });
}

const cloudflare = Effect.fn(function* <T>(
  token: Redacted.Redacted,
  method: HttpMethod.HttpMethod,
  route: string,
  schema: z.ZodType<T>,
  body?: JsonValue,
) {
  const subject = `${method} ${route}`;

  if (!isHeaderSafeCredential(token)) {
    return yield* new CloudflareError({
      operation: "request",
      reason: "InvalidToken",
      subject,
      message:
        "The Cloudflare API token is empty or has characters that cannot be sent, such as spaces or symbols outside plain ASCII. Copy the token again from Cloudflare, then enter it again.",
    });
  }

  const request = HttpClientRequest.make(method)(`${API}${route}`).pipe(
    HttpClientRequest.bearerToken(token),
    HttpClientRequest.setHeader("Content-Type", "application/json"),
  );

  const response = yield* fetchJson(
    body === undefined ? request : HttpClientRequest.bodyJsonUnsafe(request, body),
  );

  const envelope = envelopeSchema.safeParse(response.body);

  if (!envelope.success) return yield* unexpected(subject, response.status);

  if (!envelope.data.success) {
    const reason = envelope.data.errors.map((error) => error.message).join("; ");
    const denied = response.status === 401 || response.status === 403;

    return yield* new CloudflareError({
      operation: "request",
      reason: "Rejected",
      subject,
      message: `Cloudflare ${subject} failed: ${reason || response.status}. ${
        denied
          ? "Check the API token's permissions, then enter it again."
          : "Try again in a moment, then enter the token again."
      }`,
    });
  }

  const result = schema.safeParse(envelope.data.result);

  if (!result.success) return yield* unexpected(subject, response.status);

  return result.data;
});

const zoneSchema = z.object({
  id: z.string(),
  name: z.string(),
  account: z.object({ id: z.string() }),
});

/** Finds the zone matching `hostname` or one of its parent domains, or fails with `NoZone`. */
const findZone = Effect.fn(function* (token: Redacted.Redacted, hostname: string) {
  const labels = hostname.split(".");

  for (let start = 0; start < labels.length - 1; start += 1) {
    const name = labels.slice(start).join(".");

    const zones = yield* cloudflare(
      token,
      "GET",
      `/zones?name=${encodeURIComponent(name)}`,
      z.array(zoneSchema),
    );

    if (zones[0]) return zones[0];
  }

  return yield* new CloudflareError({
    operation: "findZone",
    reason: "NoZone",
    subject: hostname,
    message: `No Cloudflare zone this token can edit contains ${hostname}. Check the token's zone permissions, then enter it again.`,
  });
});

const tunnelSchema = z.object({ id: z.string(), name: z.string() });

const findOrCreateTunnel = Effect.fn(function* (
  token: Redacted.Redacted,
  accountId: string,
  name: string,
) {
  const existing = yield* cloudflare(
    token,
    "GET",
    `/accounts/${accountId}/cfd_tunnel?is_deleted=false&name=${encodeURIComponent(name)}`,
    z.array(tunnelSchema),
  );

  if (existing[0]) return existing[0];

  return yield* cloudflare(token, "POST", `/accounts/${accountId}/cfd_tunnel`, tunnelSchema, {
    name,
    config_src: "cloudflare",
  });
});

const dnsRecordSchema = z.object({ id: z.string(), type: z.string(), content: z.string() });

const pointHostnameAtTunnel = Effect.fn(function* (
  token: Redacted.Redacted,
  zoneId: string,
  hostname: string,
  tunnelId: string,
) {
  const records = yield* cloudflare(
    token,
    "GET",
    `/zones/${zoneId}/dns_records?name=${encodeURIComponent(hostname)}`,
    z.array(dnsRecordSchema),
  );

  const blocking = records.find((record) => record.type !== "CNAME");

  if (blocking) {
    return yield* new CloudflareError({
      operation: "pointHostnameAtTunnel",
      reason: "BlockingRecord",
      subject: hostname,
      message: `${hostname} already has a ${blocking.type} record. Delete it in Cloudflare, then enter the API token again.`,
    });
  }

  const existing = records[0];

  yield* cloudflare(
    token,
    existing ? "PUT" : "POST",
    `/zones/${zoneId}/dns_records${existing ? `/${existing.id}` : ""}`,
    dnsRecordSchema,
    { type: "CNAME", name: hostname, content: `${tunnelId}.cfargotunnel.com`, proxied: true },
  );
});

/** The Cloudflare API, for the tunnel and DNS record that `huia setup site` creates. */
export interface ICloudflare {
  /**
   * Provisions a Cloudflare Tunnel and proxied CNAME for `hostname` with the API token `token`.
   *
   * @returns The tunnel token, `CloudflareError` when Cloudflare refuses a request, finds no zone, finds a blocking DNS record or answers unexpectedly, or `HttpRequestError` when Cloudflare cannot be reached or its answer is too large or a 2xx that is not JSON.
   */
  readonly createTunnel: (
    token: Redacted.Redacted,
    hostname: string,
  ) => Effect.Effect<Redacted.Redacted, CloudflareError | HttpRequestError>;
}

/** Effect service wrapping the Cloudflare API for the deploy CLI. */
export class Cloudflare extends Context.Service<Cloudflare, ICloudflare>()("huia/Cloudflare") {}

/** Builds the `Cloudflare` service on `HttpClient`. */
export const makeCloudflare = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient;

  return Cloudflare.of({
    createTunnel: Effect.fn("Cloudflare.createTunnel")(
      function* (token, hostname) {
        const zone = yield* findZone(token, hostname);
        const accountId = zone.account.id;
        const tunnel = yield* findOrCreateTunnel(token, accountId, `huia-${hostname}`);

        yield* cloudflare(
          token,
          "PUT",
          `/accounts/${accountId}/cfd_tunnel/${tunnel.id}/configurations`,
          z.unknown(),
          {
            config: {
              ingress: [{ hostname, service: "http://huia:3000" }, { service: "http_status:404" }],
            },
          },
        );
        yield* pointHostnameAtTunnel(token, zone.id, hostname, tunnel.id);

        const tunnelToken = yield* cloudflare(
          token,
          "GET",
          `/accounts/${accountId}/cfd_tunnel/${tunnel.id}/token`,
          z.string(),
        );

        return Redacted.make(tunnelToken);
      },
      Effect.provideService(HttpClient.HttpClient, client),
    ),
  });
});

/** `Cloudflare` Layer built by `makeCloudflare`; it needs an `HttpClient`. */
export const cloudflareLayerWithoutDependencies = Layer.effect(Cloudflare, makeCloudflare);

/** Production `Cloudflare` Layer on the outbound `HttpClient`. */
export const cloudflareLayer = cloudflareLayerWithoutDependencies.pipe(
  Layer.provide(outboundHttpClientLayer),
);

/** `Cloudflare` Layer with no network that creates a tunnel for every hostname. */
export const cloudflareTestLayer = Layer.succeed(Cloudflare, {
  createTunnel: () => Effect.succeed(Redacted.make("test-tunnel-token")),
});

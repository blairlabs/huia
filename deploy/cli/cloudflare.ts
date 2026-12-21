/// <reference types="node" />
import { Result } from "effect";
import { z } from "zod";
import { CloudflareError } from "./errors.ts";
import type { HttpRequestError } from "./errors.ts";
import { fetchJson, isHeaderSafeCredential } from "./http.ts";
import { liftAsyncResult } from "./lift.ts";

const API = "https://api.cloudflare.com/client/v4";

type CloudflareFailure = CloudflareError | HttpRequestError;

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

async function cloudflare<T>(
  token: string,
  method: string,
  route: string,
  schema: z.ZodType<T>,
  body?: string,
): Promise<Result.Result<T, CloudflareFailure>> {
  const subject = `${method} ${route}`;

  if (!isHeaderSafeCredential(token)) {
    return Result.fail(
      new CloudflareError({
        operation: "request",
        reason: "InvalidToken",
        subject,
        message:
          "The Cloudflare API token is empty or has characters that cannot be sent, such as spaces or symbols outside plain ASCII. Copy the token again from Cloudflare, then enter it again.",
      }),
    );
  }

  const response = await fetchJson(`${API}${route}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body,
  });

  if (Result.isFailure(response)) return Result.fail(response.failure);

  const envelope = envelopeSchema.safeParse(response.success.body);

  if (!envelope.success) return Result.fail(unexpected(subject, response.success.status));

  if (!envelope.data.success) {
    const reason = envelope.data.errors.map((error) => error.message).join("; ");
    const denied = response.success.status === 401 || response.success.status === 403;

    return Result.fail(
      new CloudflareError({
        operation: "request",
        reason: "Rejected",
        subject,
        message: `Cloudflare ${subject} failed: ${reason || response.success.status}. ${
          denied
            ? "Check the API token's permissions, then enter it again."
            : "Try again in a moment, then enter the token again."
        }`,
      }),
    );
  }

  const result = schema.safeParse(envelope.data.result);

  return result.success
    ? Result.succeed(result.data)
    : Result.fail(unexpected(subject, response.success.status));
}

const zoneSchema = z.object({
  id: z.string(),
  name: z.string(),
  account: z.object({ id: z.string() }),
});

/**
 * Finds the Cloudflare DNS zone matching `hostname` or one of its parent domains.
 *
 * @returns The zone, `CloudflareError` when no zone the token can edit contains `hostname` or Cloudflare refuses or garbles a request, or `HttpRequestError` when Cloudflare cannot be reached.
 */
export async function findZone(
  token: string,
  hostname: string,
): Promise<Result.Result<z.infer<typeof zoneSchema>, CloudflareFailure>> {
  const labels = hostname.split(".");

  for (let start = 0; start < labels.length - 1; start += 1) {
    const name = labels.slice(start).join(".");

    const zones = await cloudflare(
      token,
      "GET",
      `/zones?name=${encodeURIComponent(name)}`,
      z.array(zoneSchema),
    );

    if (Result.isFailure(zones)) return Result.fail(zones.failure);

    if (zones.success[0]) return Result.succeed(zones.success[0]);
  }

  return Result.fail(
    new CloudflareError({
      operation: "findZone",
      reason: "NoZone",
      subject: hostname,
      message: `No Cloudflare zone this token can edit contains ${hostname}. Check the token's zone permissions, then enter it again.`,
    }),
  );
}

const tunnelSchema = z.object({ id: z.string(), name: z.string() });

async function findOrCreateTunnel(
  token: string,
  accountId: string,
  name: string,
): Promise<Result.Result<z.infer<typeof tunnelSchema>, CloudflareFailure>> {
  const existing = await cloudflare(
    token,
    "GET",
    `/accounts/${accountId}/cfd_tunnel?is_deleted=false&name=${encodeURIComponent(name)}`,
    z.array(tunnelSchema),
  );

  if (Result.isFailure(existing)) return Result.fail(existing.failure);

  if (existing.success[0]) return Result.succeed(existing.success[0]);

  return await cloudflare(
    token,
    "POST",
    `/accounts/${accountId}/cfd_tunnel`,
    tunnelSchema,
    JSON.stringify({ name, config_src: "cloudflare" }),
  );
}

const dnsRecordSchema = z.object({ id: z.string(), type: z.string(), content: z.string() });

async function pointHostnameAtTunnel(
  token: string,
  zoneId: string,
  hostname: string,
  tunnelId: string,
): Promise<Result.Result<unknown, CloudflareFailure>> {
  const target = `${tunnelId}.cfargotunnel.com`;

  const records = await cloudflare(
    token,
    "GET",
    `/zones/${zoneId}/dns_records?name=${encodeURIComponent(hostname)}`,
    z.array(dnsRecordSchema),
  );

  if (Result.isFailure(records)) return records;

  const blocking = records.success.find((record) => record.type !== "CNAME");

  if (blocking) {
    return Result.fail(
      new CloudflareError({
        operation: "pointHostnameAtTunnel",
        reason: "BlockingRecord",
        subject: hostname,
        message: `${hostname} already has a ${blocking.type} record. Delete it in Cloudflare, then enter the API token again.`,
      }),
    );
  }

  const record = { type: "CNAME", name: hostname, content: target, proxied: true };
  const existing = records.success[0];

  if (existing) {
    return await cloudflare(
      token,
      "PUT",
      `/zones/${zoneId}/dns_records/${existing.id}`,
      dnsRecordSchema,
      JSON.stringify(record),
    );
  }

  return await cloudflare(
    token,
    "POST",
    `/zones/${zoneId}/dns_records`,
    dnsRecordSchema,
    JSON.stringify(record),
  );
}

async function createTunnelResult(
  token: string,
  hostname: string,
): Promise<Result.Result<string, CloudflareFailure>> {
  const zone = await findZone(token, hostname);

  if (Result.isFailure(zone)) return Result.fail(zone.failure);

  const accountId = zone.success.account.id;
  const tunnel = await findOrCreateTunnel(token, accountId, `huia-${hostname}`);

  if (Result.isFailure(tunnel)) return Result.fail(tunnel.failure);

  const configured = await cloudflare(
    token,
    "PUT",
    `/accounts/${accountId}/cfd_tunnel/${tunnel.success.id}/configurations`,
    z.unknown(),
    JSON.stringify({
      config: {
        ingress: [{ hostname, service: "http://huia:3000" }, { service: "http_status:404" }],
      },
    }),
  );

  if (Result.isFailure(configured)) return Result.fail(configured.failure);

  const pointed = await pointHostnameAtTunnel(token, zone.success.id, hostname, tunnel.success.id);

  if (Result.isFailure(pointed)) return Result.fail(pointed.failure);

  return await cloudflare(
    token,
    "GET",
    `/accounts/${accountId}/cfd_tunnel/${tunnel.success.id}/token`,
    z.string(),
  );
}

/**
 * Provisions a Cloudflare Tunnel and proxied CNAME for `hostname`.
 *
 * @returns The tunnel token, `CloudflareError` when Cloudflare refuses a request, finds no zone, finds a blocking DNS record or answers unexpectedly, or `HttpRequestError` when Cloudflare cannot be reached.
 */
export const createTunnel = liftAsyncResult(createTunnelResult);

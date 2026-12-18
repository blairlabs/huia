/// <reference types="node" />
import { z } from "zod";

const API = "https://api.cloudflare.com/client/v4";

const envelopeSchema = z.object({
  success: z.boolean(),
  errors: z.array(z.object({ message: z.string() })).default([]),
  result: z.unknown(),
});

async function cloudflare<T>(
  token: string,
  method: string,
  route: string,
  schema: z.ZodType<T>,
  body?: string,
): Promise<T> {
  const response = await fetch(`${API}${route}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body,
  });

  const envelope = envelopeSchema.parse(await response.json());

  if (!envelope.success) {
    const reason = envelope.errors.map((error) => error.message).join("; ");
    throw new Error(`Cloudflare ${method} ${route} failed: ${reason || response.status}`);
  }

  return schema.parse(envelope.result);
}

const zoneSchema = z.object({
  id: z.string(),
  name: z.string(),
  account: z.object({ id: z.string() }),
});

/** Finds the Cloudflare DNS zone matching `hostname` or one of its parent domains. */
export async function findZone(token: string, hostname: string) {
  const labels = hostname.split(".");

  for (let start = 0; start < labels.length - 1; start += 1) {
    const name = labels.slice(start).join(".");

    const zones = await cloudflare(
      token,
      "GET",
      `/zones?name=${encodeURIComponent(name)}`,
      z.array(zoneSchema),
    );

    if (zones[0]) return zones[0];
  }

  throw new Error(`No Cloudflare zone this token can edit contains ${hostname}.`);
}

const tunnelSchema = z.object({ id: z.string(), name: z.string() });

async function findOrCreateTunnel(token: string, accountId: string, name: string) {
  const existing = await cloudflare(
    token,
    "GET",
    `/accounts/${accountId}/cfd_tunnel?is_deleted=false&name=${encodeURIComponent(name)}`,
    z.array(tunnelSchema),
  );

  if (existing[0]) return existing[0];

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
): Promise<void> {
  const target = `${tunnelId}.cfargotunnel.com`;

  const records = await cloudflare(
    token,
    "GET",
    `/zones/${zoneId}/dns_records?name=${encodeURIComponent(hostname)}`,
    z.array(dnsRecordSchema),
  );

  const blocking = records.find((record) => record.type !== "CNAME");

  if (blocking) {
    throw new Error(
      `${hostname} already has a ${blocking.type} record. Delete it in Cloudflare, then run huia setup again.`,
    );
  }

  const record = { type: "CNAME", name: hostname, content: target, proxied: true };
  const existing = records[0];

  if (existing) {
    await cloudflare(
      token,
      "PUT",
      `/zones/${zoneId}/dns_records/${existing.id}`,
      dnsRecordSchema,
      JSON.stringify(record),
    );

    return;
  }

  await cloudflare(
    token,
    "POST",
    `/zones/${zoneId}/dns_records`,
    dnsRecordSchema,
    JSON.stringify(record),
  );
}

/** Provisions a Cloudflare Tunnel and proxied CNAME for `hostname`, returning the tunnel token. */
export async function createTunnel(token: string, hostname: string): Promise<string> {
  const zone = await findZone(token, hostname);
  const accountId = zone.account.id;
  const tunnel = await findOrCreateTunnel(token, accountId, `huia-${hostname}`);

  await cloudflare(
    token,
    "PUT",
    `/accounts/${accountId}/cfd_tunnel/${tunnel.id}/configurations`,
    z.unknown(),
    JSON.stringify({
      config: {
        ingress: [{ hostname, service: "http://huia:3000" }, { service: "http_status:404" }],
      },
    }),
  );

  await pointHostnameAtTunnel(token, zone.id, hostname, tunnel.id);

  return await cloudflare(
    token,
    "GET",
    `/accounts/${accountId}/cfd_tunnel/${tunnel.id}/token`,
    z.string(),
  );
}

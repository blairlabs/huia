import { CLIENT_IP_HEADER, clientIpHeaderName } from "@/shared/auth";

function clientIp(headers: Headers): string | null {
  const fromCloudflare = headers.get("cf-connecting-ip")?.trim();

  if (fromCloudflare) return fromCloudflare;

  return headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || null;
}

export function atAppOrigin(
  request: Request,
  appUrl: string,
  proxySecret: string | undefined,
): Request {
  const url = new URL(request.url);
  const proxied = new Request(new URL(`${url.pathname}${url.search}`, appUrl), request);
  const ip = clientIp(request.headers);

  const forged = Array.from(proxied.headers.keys()).filter((name) =>
    name.startsWith(CLIENT_IP_HEADER),
  );

  for (const name of forged) proxied.headers.delete(name);

  if (ip) proxied.headers.set(clientIpHeaderName(proxySecret), ip);

  return proxied;
}

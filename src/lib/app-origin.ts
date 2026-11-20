import { CLIENT_IP_HEADER } from "@/shared/auth";

function clientIp(headers: Headers): string | null {
  const fromCloudflare = headers.get("cf-connecting-ip")?.trim();

  if (fromCloudflare) return fromCloudflare;

  return headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || null;
}

export function atAppOrigin(request: Request, appUrl: string): Request {
  const url = new URL(request.url);
  const proxied = new Request(new URL(`${url.pathname}${url.search}`, appUrl), request);
  const ip = clientIp(request.headers);

  proxied.headers.delete(CLIENT_IP_HEADER);

  if (ip) proxied.headers.set(CLIENT_IP_HEADER, ip);

  return proxied;
}

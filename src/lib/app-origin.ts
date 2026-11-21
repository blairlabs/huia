import { CLIENT_IP_HEADER, clientIpHeaderName } from "@/shared/auth";

function clientIp(headers: Headers): string | null {
  const fromCloudflare = headers.get("cf-connecting-ip")?.trim();

  if (fromCloudflare) return fromCloudflare;

  return headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || null;
}

export async function readCappedBody(request: Request, maxBytes: number): Promise<string | null> {
  const reader = request.body?.getReader();

  if (!reader) return "";

  const decoder = new TextDecoder();
  let body = "";
  let size = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) return body + decoder.decode();

      size += value.byteLength;

      if (size > maxBytes) {
        await reader.cancel();

        return null;
      }

      body += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  }
}

export function isFromOrigin(request: Request, appUrl: string): boolean {
  return request.headers.get("origin") === new URL(appUrl).origin;
}

export function forwardWithClientIp(
  request: Request,
  url: string,
  body: string,
  proxySecret: string | undefined,
): Request {
  const ip = clientIp(request.headers);

  const headers = new Headers({
    "content-type": "application/json",
    "accept-encoding": "identity",
  });

  headers.set(clientIpHeaderName(proxySecret), ip ?? "");

  return new Request(url, { method: request.method, headers, body });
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

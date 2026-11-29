import { clientIp } from "@/lib/client-ip";
import { clientIpHeaderName } from "@/shared/auth";

const AUTH_REQUEST_HEADERS = [
  "authorization",
  "content-type",
  "cookie",
  "origin",
  "referer",
  "sec-fetch-dest",
  "sec-fetch-mode",
  "sec-fetch-site",
  "user-agent",
];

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
  peerAddress: string | undefined,
): Request {
  const ip = clientIp(request, peerAddress, proxySecret);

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
  peerAddress: string | undefined,
): Request {
  const url = new URL(request.url);
  const ip = clientIp(request, peerAddress, proxySecret);
  const headers = new Headers();

  for (const name of AUTH_REQUEST_HEADERS) {
    const value = request.headers.get(name);

    if (value !== null) headers.set(name, value);
  }

  if (ip) headers.set(clientIpHeaderName(proxySecret), ip);

  return new Request(new Request(new URL(`${url.pathname}${url.search}`, appUrl), request), {
    headers,
  });
}

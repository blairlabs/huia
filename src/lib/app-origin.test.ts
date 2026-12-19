import { createServer } from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import { convexBetterAuthReactStart } from "@convex-dev/better-auth/react-start";
import { Option, Result } from "effect";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import {
  asNavigationRedirect,
  atAppOrigin,
  forwardWithClientIp,
  isFromOrigin,
  readCappedBody,
  RequestBodyError,
} from "@/lib/app-origin";

const APP_URL = "https://events.example.org";

test("a request that reached the server over plain HTTP is proxied at the public HTTPS origin", async () => {
  const request = new Request("http://huia:3000/api/auth/callback/oidc?code=abc&state=xyz", {
    method: "POST",
    headers: { cookie: "better-auth.state=1" },
    body: "payload",
  });

  const proxied = atAppOrigin(request, APP_URL, "s3cret", "10.0.0.5");

  expect(proxied.url).toBe(`${APP_URL}/api/auth/callback/oidc?code=abc&state=xyz`);
  expect(proxied.headers.get("cookie")).toBe("better-auth.state=1");
  await expect(proxied.text()).resolves.toBe("payload");
});

test("a browser on the dev server is counted as loopback", () => {
  for (const url of [
    "http://localhost:3000/api/auth/get-session",
    "http://127.0.0.1:3000/api/auth/get-session",
    "http://[::1]:3000/api/auth/get-session",
  ]) {
    const proxied = atAppOrigin(
      new Request(url, { headers: { "x-huia-client-ip": "10.0.0.1" } }),
      APP_URL,
      "s3cret",
      undefined,
    );

    expect(proxied.headers.get("x-huia-client-ip-s3cret")).toBe("127.0.0.1");
    expect(proxied.headers.get("x-huia-client-ip")).toBeNull();
  }
});

test("a request with no trusted address keeps the shared rate-limit bucket", () => {
  const proxied = atAppOrigin(
    new Request("http://huia:3000/api/auth/sign-in/email"),
    APP_URL,
    "s3cret",
    undefined,
  );

  expect(proxied.headers.get("x-huia-client-ip-s3cret")).toBeNull();
});

test("the client IP travels under a header name only the proxy knows", () => {
  const forged = {
    "x-huia-client-ip": "10.0.0.1",
    "x-huia-client-ip-guess": "10.0.0.2",
  };

  const viaCaddy = atAppOrigin(
    new Request("http://huia:3000/api/auth/sign-in/email", {
      headers: { ...forged, "x-forwarded-for": "198.51.100.7" },
    }),
    APP_URL,
    "s3cret",
    "10.0.0.5",
  );

  const viaTunnel = atAppOrigin(
    new Request("http://huia:3000/api/auth/sign-in/email", {
      headers: { ...forged, "cf-connecting-ip": "203.0.113.9" },
    }),
    APP_URL,
    "s3cret",
    "10.0.0.5",
  );

  expect(viaCaddy.headers.get("x-huia-client-ip-s3cret")).toBe("198.51.100.7");
  expect(viaTunnel.headers.get("x-huia-client-ip-s3cret")).toBe("203.0.113.9");
  expect(viaCaddy.headers.get("x-huia-client-ip")).toBeNull();
  expect(viaCaddy.headers.get("x-huia-client-ip-guess")).toBeNull();
});

test("a forwarded Verification code request carries only the body and the proxy-only client IP", async () => {
  const request = new Request("http://huia:3000/api/verification-code", {
    method: "POST",
    headers: {
      cookie: "better-auth.session=secret",
      "x-huia-client-ip": "10.0.0.1",
      "x-forwarded-for": "198.51.100.7",
    },
  });

  const forwarded = forwardWithClientIp(
    request,
    "https://deployment.convex.site/api/verification-code",
    '{"email":"ana@example.com"}',
    "s3cret",
    "10.0.0.5",
  );

  expect(forwarded.url).toBe("https://deployment.convex.site/api/verification-code");
  expect(Object.fromEntries(forwarded.headers)).toEqual({
    "accept-encoding": "identity",
    "content-type": "application/json",
    "x-huia-client-ip-s3cret": "198.51.100.7",
  });
  await expect(forwarded.text()).resolves.toBe('{"email":"ana@example.com"}');
});

function codeRequest(headers: Record<string, string>) {
  return new Request("http://huia:3000/api/verification-code", { method: "POST", headers });
}

test("only a request from the app's own origin may ask for a Verification code", () => {
  expect(isFromOrigin(codeRequest({ origin: APP_URL }), APP_URL)).toBe(true);
  expect(isFromOrigin(codeRequest({ origin: "https://attacker.example" }), APP_URL)).toBe(false);
  expect(isFromOrigin(codeRequest({}), APP_URL)).toBe(false);
});

test("a forwarded request without a client IP still carries the proxy-only header, empty", () => {
  const forwarded = forwardWithClientIp(
    new Request("http://huia:3000/api/verification-code", { method: "POST" }),
    "https://deployment.convex.site/api/verification-code",
    "{}",
    "s3cret",
    undefined,
  );

  expect(forwarded.headers.get("x-huia-client-ip-s3cret")).toBe("");
});

function post(body: string) {
  return new Request("http://huia:3000/api/verification-code", { method: "POST", body });
}

test("a code request body over the cap is refused before it is read in full", async () => {
  await expect(readCappedBody(post("x".repeat(16)), 16)).resolves.toStrictEqual(
    Result.succeed("x".repeat(16)),
  );

  const tooLarge = Option.getOrThrow(
    Result.getFailure(await readCappedBody(post("x".repeat(17)), 16)),
  );

  expect(tooLarge).toBeInstanceOf(RequestBodyError);
  expect(tooLarge).toMatchObject({
    operation: "readCappedBody",
    reason: "TooLarge",
    maxBytes: 16,
  });
});

test("a code request body whose stream fails is a read failure, not an oversized body", async () => {
  const streamFailure = new TypeError("client went away");

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("{"));
      controller.error(streamFailure);
    },
  });

  const init: RequestInit & { duplex: "half" } = { method: "POST", body, duplex: "half" };
  const request = new Request("http://huia:3000/api/verification-code", init);

  const failed = Option.getOrThrow(Result.getFailure(await readCappedBody(request, 16)));

  expect(failed).toBeInstanceOf(RequestBodyError);
  expect(failed).toMatchObject({ reason: "ReadFailed", cause: streamFailure });
});

const PROXY_HEADERS = {
  "cf-connecting-ip": "203.0.113.30",
  "cf-ipcountry": "NZ",
  "cf-ray": "8f00000000000000-AKL",
  "cf-visitor": '{"scheme":"https"}',
  "cdn-loop": "cloudflare",
  forwarded: "for=203.0.113.30;proto=https",
  "true-client-ip": "203.0.113.30",
  via: "1.1 google",
  "x-forwarded-for": "203.0.113.30, 172.70.0.1",
  "x-forwarded-host": "events.example.org",
  "x-forwarded-proto": "https",
  "x-huia-proxy-secret": "s3cret",
  "x-real-ip": "203.0.113.30",
};

async function captureUpstreamHeaders(
  send: (upstreamUrl: string) => Promise<Response>,
): Promise<IncomingHttpHeaders> {
  let received: IncomingHttpHeaders = {};

  const server = createServer((request, response) => {
    received = request.headers;
    request.resume();
    request.on("end", () => response.end("{}"));
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = z.object({ port: z.number() }).parse(server.address());

  try {
    await send(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
  }

  return received;
}

test("a sign-in that arrived through Cloudflare reaches Convex without proxy headers, so Cloudflare does not refuse it", async () => {
  const request = new Request("http://huia:3000/api/auth/sign-in/email", {
    method: "POST",
    headers: {
      ...PROXY_HEADERS,
      origin: APP_URL,
      cookie: "better-auth.session_token=abc",
      "content-type": "application/json",
      "user-agent": "Mozilla/5.0",
    },
    body: '{"email":"ana@example.com","password":"hunter22"}',
  });

  const received = await captureUpstreamHeaders((convexSiteUrl) =>
    convexBetterAuthReactStart({ convexUrl: "http://127.0.0.1:1", convexSiteUrl }).handler(
      atAppOrigin(request, APP_URL, "s3cret", "10.0.0.5"),
    ),
  );

  for (const name of Object.keys(PROXY_HEADERS)) expect(received[name]).toBeUndefined();
  expect(received.cookie).toBe("better-auth.session_token=abc");
  expect(received.origin).toBe(APP_URL);
  expect(received["content-type"]).toBe("application/json");
  expect(received["user-agent"]).toBe("Mozilla/5.0");
  expect(received["x-huia-client-ip-s3cret"]).toBe("203.0.113.30");
  expect(received["x-better-auth-forwarded-host"]).toBe("events.example.org");
});

test("a Verification code request that arrived through Cloudflare reaches Convex without proxy headers", async () => {
  const request = new Request("http://huia:3000/api/verification-code", {
    method: "POST",
    headers: { ...PROXY_HEADERS, origin: APP_URL },
  });

  const received = await captureUpstreamHeaders((convexSiteUrl) =>
    fetch(
      forwardWithClientIp(
        request,
        `${convexSiteUrl}/api/verification-code`,
        "{}",
        "s3cret",
        "10.0.0.5",
      ),
    ),
  );

  for (const name of Object.keys(PROXY_HEADERS)) expect(received[name]).toBeUndefined();
  expect(received["x-huia-client-ip-s3cret"]).toBe("203.0.113.30");
});

function authorizeNavigation(mode: string, path = "/api/auth/oauth2/authorize?client_id=a") {
  return new Request(`${APP_URL}${path}`, { headers: { "sec-fetch-mode": mode } });
}

function redirectReply(init?: { status: number; location: string }) {
  const headers = new Headers({ "content-type": "application/json" });

  headers.append("set-cookie", "oauth=1; Path=/");

  if (init) headers.set("location", init.location);

  return new Response(JSON.stringify({ redirect: true, url: "/consent?sig=x" }), {
    status: init?.status ?? 200,
    headers,
  });
}

test("a browser navigating to authorize is redirected even when the proxy's fetch hid that it navigated", async () => {
  const response = await asNavigationRedirect(authorizeNavigation("navigate"), redirectReply());

  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("/consent?sig=x");
  expect(response.headers.getSetCookie()).toEqual(["oauth=1; Path=/"]);
});

test("single sign-on that started from an AI assistant continues to consent, not the dashboard", async () => {
  const response = await asNavigationRedirect(
    authorizeNavigation("navigate", "/api/auth/callback/oidc?code=c&state=s"),
    redirectReply({ status: 302, location: "/dashboard" }),
  );

  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("/consent?sig=x");
});

test("a script's fetch keeps its JSON answer, and a plain redirect is left alone", async () => {
  const fromScript = await asNavigationRedirect(authorizeNavigation("cors"), redirectReply());

  const plain = await asNavigationRedirect(
    authorizeNavigation("navigate", "/api/auth/callback/oidc"),
    new Response(null, { status: 302, headers: { location: "/dashboard" } }),
  );

  expect(fromScript.status).toBe(200);
  expect(plain.headers.get("location")).toBe("/dashboard");
});

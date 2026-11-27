import { expect, test } from "vite-plus/test";
import { atAppOrigin, forwardWithClientIp, isFromOrigin, readCappedBody } from "@/lib/app-origin";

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
      headers: { ...forged, "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "172.70.0.1" },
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
  await expect(readCappedBody(post("x".repeat(16)), 16)).resolves.toBe("x".repeat(16));
  await expect(readCappedBody(post("x".repeat(17)), 16)).resolves.toBeNull();
});

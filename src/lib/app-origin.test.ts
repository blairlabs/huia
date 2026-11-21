import { expect, test } from "vite-plus/test";
import { atAppOrigin } from "@/lib/app-origin";

const APP_URL = "https://events.example.org";

test("a request that reached the server over plain HTTP is proxied at the public HTTPS origin", async () => {
  const request = new Request("http://huia:3000/api/auth/callback/oidc?code=abc&state=xyz", {
    method: "POST",
    headers: { cookie: "better-auth.state=1" },
    body: "payload",
  });

  const proxied = atAppOrigin(request, APP_URL, "s3cret");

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
  );

  const viaTunnel = atAppOrigin(
    new Request("http://huia:3000/api/auth/sign-in/email", {
      headers: { ...forged, "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.1.1.1" },
    }),
    APP_URL,
    "s3cret",
  );

  expect(viaCaddy.headers.get("x-huia-client-ip-s3cret")).toBe("198.51.100.7");
  expect(viaTunnel.headers.get("x-huia-client-ip-s3cret")).toBe("203.0.113.9");
  expect(viaCaddy.headers.get("x-huia-client-ip")).toBeNull();
  expect(viaCaddy.headers.get("x-huia-client-ip-guess")).toBeNull();
});

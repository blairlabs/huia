import { expect, test } from "vite-plus/test";
import { atAppOrigin } from "@/lib/app-origin";

test("a request that reached the server over plain HTTP is proxied at the public HTTPS origin", async () => {
  const request = new Request("http://huia:3000/api/auth/callback/oidc?code=abc&state=xyz", {
    method: "POST",
    headers: { cookie: "better-auth.state=1" },
    body: "payload",
  });

  const proxied = atAppOrigin(request, "https://events.example.org");

  expect(proxied.url).toBe("https://events.example.org/api/auth/callback/oidc?code=abc&state=xyz");
  expect(proxied.headers.get("cookie")).toBe("better-auth.state=1");
  await expect(proxied.text()).resolves.toBe("payload");
});

test("the client IP comes from the proxy in front of Huia, not from the client", () => {
  const spoofed = { "x-huia-client-ip": "10.0.0.1" };

  const viaCaddy = atAppOrigin(
    new Request("http://huia:3000/api/auth/sign-in/email", {
      headers: { ...spoofed, "x-forwarded-for": "198.51.100.7" },
    }),
    "https://events.example.org",
  );

  const viaTunnel = atAppOrigin(
    new Request("http://huia:3000/api/auth/sign-in/email", {
      headers: { ...spoofed, "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.1.1.1" },
    }),
    "https://events.example.org",
  );

  expect(viaCaddy.headers.get("x-huia-client-ip")).toBe("198.51.100.7");
  expect(viaTunnel.headers.get("x-huia-client-ip")).toBe("203.0.113.9");
});

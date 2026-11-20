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

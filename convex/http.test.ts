import { afterEach, expect, test, vi } from "vite-plus/test";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("the JWKS key set is routed on its own so Better Auth never rate limits it", async () => {
  vi.stubEnv("APP_URL", "http://localhost:3000");

  const router = (await import("@/convex/http")).default;

  expect(router.lookup("/api/auth/convex/jwks", "GET")?.[2]).toBe("/api/auth/convex/jwks");
  expect(router.lookup("/api/auth/sign-in/email", "GET")?.[2]).toBe("/api/auth/*");
});

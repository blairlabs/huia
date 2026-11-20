import { afterEach, expect, test, vi } from "vite-plus/test";
import { requireAuthSecret } from "@/convex/auth";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("outside local mode, sign-in refuses to start without a strong proxy secret", () => {
  vi.stubEnv("AUTH_PROXY_SECRET", "short");

  expect(() => requireAuthSecret("AUTH_PROXY_SECRET", true)).toThrow("AUTH_PROXY_SECRET");
  expect(requireAuthSecret("AUTH_PROXY_SECRET", false)).toBe("short");
});

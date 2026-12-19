import { afterEach, expect, test, vi } from "vite-plus/test";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

test("the server refuses to boot with a proxy secret that cannot name a header", async () => {
  vi.stubEnv("VITE_APP_URL", "https://huia.example.org");
  vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");
  vi.stubEnv("HUIA_AUTH_PROXY_SECRET", "leaked secret/7f3a");

  await expect(import("./server-env-plugin")).rejects.toThrow(
    "HUIA_AUTH_PROXY_SECRET has characters an HTTP header name cannot carry",
  );
});

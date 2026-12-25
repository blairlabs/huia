import { afterEach, expect, test, vi } from "vite-plus/test";
import { serverLogLines } from "@/lib/server-log-test-helper";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

test("the server refuses to boot with a proxy secret that cannot name a header", async () => {
  vi.stubEnv("VITE_APP_URL", "https://huia.example.org");
  vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");
  vi.stubEnv("HUIA_AUTH_PROXY_SECRET", "leaked secret/7f3a");

  await expect(import("@/lib/server-env")).rejects.toThrow(
    "HUIA_AUTH_PROXY_SECRET has characters an HTTP header name cannot carry",
  );
});

/** Starts a server at `appUrl` without a proxy secret, as `src/worker.ts` does, and returns the warnings it logs. */
async function warningsWithoutSecret(appUrl: string) {
  vi.stubEnv("VITE_APP_URL", appUrl);
  vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");
  vi.stubEnv("HUIA_AUTH_PROXY_SECRET", "");
  const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
  const { warnMissingProxySecret } = await import("@/lib/server-env");

  warnMissingProxySecret();

  return serverLogLines(warned);
}

test("a public server without a proxy secret starts and warns once", async () => {
  expect(await warningsWithoutSecret("https://huia.example.org")).toEqual([
    expect.objectContaining({
      severity: "WARNING",
      message: expect.stringContaining("HUIA_AUTH_PROXY_SECRET is not set"),
    }),
  ]);
});

test("a local server without a proxy secret starts without a warning", async () => {
  expect(await warningsWithoutSecret("http://localhost:3000")).toEqual([]);
});

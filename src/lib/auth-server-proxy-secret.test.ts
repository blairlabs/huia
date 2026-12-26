import { inspect } from "node:util";
import { expect, test, vi } from "vite-plus/test";

const APP_URL = "http://localhost:3000";

test("a proxy secret that cannot name a header fails the server load without printing the secret", async () => {
  const secret = "leaked secret/7f3a";
  vi.stubEnv("VITE_APP_URL", APP_URL);
  vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");
  vi.stubEnv("HUIA_AUTH_PROXY_SECRET", secret);
  const logs = ["log", "info", "warn", "error"] as const;
  const logged = logs.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));

  const [failure] = await Promise.allSettled([import("@/lib/auth-server")]);

  const printed = inspect(
    logged.map((spy) => spy.mock.calls),
    { depth: null },
  );

  for (const spy of logged) spy.mockRestore();

  expect(failure).toMatchObject({
    status: "rejected",
    reason: { message: expect.stringContaining("HUIA_AUTH_PROXY_SECRET") },
  });
  expect(failure).not.toHaveProperty("reason.cause");
  expect(failure?.status === "rejected" && inspect(failure.reason)).not.toContain(secret);
  expect(printed).not.toContain(secret);
});

import { Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { AppUrlConfigError, getAppUrl } from "@/convex/lib/appUrl";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("the app URL is returned without a trailing slash", () => {
  vi.stubEnv("APP_URL", "https://events.example.com/");

  expect(getAppUrl()).toEqual(Result.succeed("https://events.example.com"));
});

test("a missing app URL outside local deployments is a typed config error", () => {
  vi.stubEnv("APP_URL", "");
  vi.stubEnv("CONVEX_CLOUD_URL", "https://happy-animal-123.convex.cloud");

  const appUrl = getAppUrl();
  const failure = Result.isFailure(appUrl) ? appUrl.failure : null;

  expect(failure).toBeInstanceOf(AppUrlConfigError);
  expect(failure).toMatchObject({
    operation: "getAppUrl",
    reason: "AppUrlMissing",
    message: expect.stringContaining("APP_URL is not configured"),
  });
});

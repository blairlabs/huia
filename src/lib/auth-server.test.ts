import { Option, Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";

const CONVEX_SITE_URL = "https://happy-animal-123.convex.site";

vi.stubEnv("VITE_APP_URL", "http://localhost:3000");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const { requireConvexSiteUrl, ServerConfigError } = await import("@/lib/auth-server");

afterEach(() => {
  vi.unstubAllEnvs();
});

function configFailure() {
  return Option.getOrThrow(Result.getFailure(requireConvexSiteUrl()));
}

test("a Convex site URL that is unset, not http, or the .convex.cloud URL is a config failure", () => {
  vi.stubEnv("VITE_CONVEX_SITE_URL", "");

  expect(configFailure()).toBeInstanceOf(ServerConfigError);
  expect(configFailure()).toMatchObject({ reason: "Missing", variable: "VITE_CONVEX_SITE_URL" });

  for (const invalid of ["https://happy-animal-123.convex.cloud", "mailto:ops@example.org"]) {
    vi.stubEnv("VITE_CONVEX_SITE_URL", invalid);

    expect(configFailure()).toMatchObject({ reason: "InvalidUrl" });
  }

  vi.stubEnv("VITE_CONVEX_SITE_URL", CONVEX_SITE_URL);

  expect(requireConvexSiteUrl()).toStrictEqual(Result.succeed(CONVEX_SITE_URL));
});

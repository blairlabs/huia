import { afterEach, expect, test, vi } from "vite-plus/test";
import { publicEnvScript } from "@/lib/runtime-env";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("the server renders its settings for the browser", () => {
  vi.stubEnv("VITE_APP_URL", "https://events.example.org");
  vi.stubEnv("CONVEX_DEPLOY_KEY", "prod:secret");

  const script = publicEnvScript();

  expect(script).toContain('"VITE_APP_URL":"https://events.example.org"');
  expect(script).not.toContain("prod:secret");
});

test("a setting that is only spaces counts as unset", () => {
  vi.stubEnv("VITE_APP_URL", " https://events.example.org ");
  vi.stubEnv("VITE_SENTRY_DSN", "  ");

  const script = publicEnvScript();

  expect(script).toContain('"VITE_APP_URL":"https://events.example.org"');
  expect(script).not.toContain("VITE_SENTRY_DSN");
});

test("the rendered settings cannot close the script tag", () => {
  vi.stubEnv("VITE_APP_URL", "https://example.org/</script><script>alert(1)</script>");

  expect(publicEnvScript()).not.toContain("</script>");
});

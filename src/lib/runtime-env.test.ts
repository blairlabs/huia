import { afterEach, expect, test, vi } from "vite-plus/test";
import { publicEnvScript } from "@/lib/runtime-env";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("the server renders the container's settings for the browser", () => {
  vi.stubEnv("VITE_APP_URL", "https://events.example.org");
  vi.stubEnv("CONVEX_DEPLOY_KEY", "prod:secret");

  const script = publicEnvScript();

  expect(script).toContain('"VITE_APP_URL":"https://events.example.org"');
  expect(script).not.toContain("prod:secret");
});

test("the rendered settings cannot close the script tag", () => {
  vi.stubEnv("VITE_APP_URL", "https://example.org/</script><script>alert(1)</script>");

  expect(publicEnvScript()).not.toContain("</script>");
});

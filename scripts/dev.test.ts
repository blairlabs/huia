import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "vite-plus/test";

test("an app URL that is not a URL stops pnpm dev before it starts anything", () => {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(import.meta.dirname, "dev.ts")],
    {
      encoding: "utf8",
      env: { ...process.env, CONVEX_DEPLOYMENT: "dev:huia-test", VITE_APP_URL: "events" },
    },
  );

  expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
  expect(stderr).toContain('Expected a valid URL string\n  at ["VITE_APP_URL"]');
  expect(stderr).not.toContain("    at ");
});

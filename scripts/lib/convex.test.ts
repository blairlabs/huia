import { afterEach, expect, test, vi } from "vite-plus/test";
import { convexProcessEnv } from "./convex.ts";

const antigravityTemp = "/home/developer/.t3/userdata/antigravity-tmp/ac0a3dfd6ddd/run-Z3MAVm";

afterEach(() => vi.unstubAllEnvs());

test.skipIf(process.platform === "win32")(
  "local Convex uses a short temp path under Antigravity",
  () => {
    vi.stubEnv("TMPDIR", antigravityTemp);

    expect(convexProcessEnv({ kind: "local" }).TMPDIR).toBe("/tmp");
  },
);

test.skipIf(process.platform === "win32")(
  "local Convex keeps a custom temp path outside Antigravity",
  () => {
    const customTemp = "/tmp/lectern-custom";
    vi.stubEnv("TMPDIR", customTemp);

    expect(convexProcessEnv({ kind: "local" }).TMPDIR).toBe(customTemp);
  },
);

test("cloud Convex inherits the Antigravity temp path", () => {
  vi.stubEnv("TMPDIR", antigravityTemp);

  expect(convexProcessEnv({ kind: "cloud", deployment: "dev:lectern" }).TMPDIR).toBe(
    antigravityTemp,
  );
});

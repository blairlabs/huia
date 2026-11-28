import { describe, expect, it } from "vite-plus/test";
import config from "./nitro.config";

describe("nitro config", () => {
  it("targets the bun preset", () => {
    expect(config.preset).toBe("bun");
  });

  it("forbids framing on every response", () => {
    expect(config.routeRules?.["/**"]?.headers).toStrictEqual({
      "Content-Security-Policy": "frame-ancestors 'none'",
      "X-Frame-Options": "DENY",
    });
  });
});

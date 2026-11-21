import { describe, expect, it } from "vite-plus/test";
import config from "./nitro.config";

describe("nitro config", () => {
  it("forbids framing on every response", () => {
    expect(config.routeRules?.["/**"]?.headers).toStrictEqual({
      "Content-Security-Policy": "frame-ancestors 'none'",
      "X-Frame-Options": "DENY",
    });
  });
});

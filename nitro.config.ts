import { defineConfig } from "nitro";

export default defineConfig({
  handlers: [{ route: "/healthz", handler: "./health.ts" }],
  routeRules: {
    "/**": {
      headers: {
        "Content-Security-Policy": "frame-ancestors 'none'",
        "X-Frame-Options": "DENY",
      },
    },
  },
});

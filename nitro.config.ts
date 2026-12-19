import { defineConfig } from "nitro";

/** Nitro configuration for the Bun runtime, boot-time server environment check, `/health` endpoint, and clickjacking protection headers. */
export default defineConfig({
  preset: "bun",
  plugins: ["./server-env-plugin.ts"],
  handlers: [{ route: "/health", handler: "./health.ts" }],
  routeRules: {
    "/**": {
      headers: {
        "Content-Security-Policy": "frame-ancestors 'none'",
        "X-Frame-Options": "DENY",
      },
    },
  },
});

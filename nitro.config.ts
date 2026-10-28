import { defineConfig } from "nitro";

export default defineConfig({
  handlers: [{ route: "/healthz", handler: "./health.ts" }],
});

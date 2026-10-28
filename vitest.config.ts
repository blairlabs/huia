import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Convex functions import through the "@/convex" alias, which the app resolves
// from tsconfig. Vitest needs the same mapping to load those modules.
const convexDirectory = fileURLToPath(new URL("./convex", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@/convex": convexDirectory,
    },
  },
  test: {
    environment: "edge-runtime",
    include: ["convex/**/*.test.ts"],
  },
});

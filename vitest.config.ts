import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

const root = import.meta.dirname;

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\/convex\//, replacement: `${path.join(root, "convex")}/` },
      { find: /^@\/shared\//, replacement: `${path.join(root, "shared")}/` },
      { find: /^@\//, replacement: `${path.join(root, "src")}/` },
    ],
  },
  test: {
    environment: "edge-runtime",
    exclude: [...configDefaults.exclude, ".claude/worktrees/**"],
  },
});

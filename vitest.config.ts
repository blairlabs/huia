import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

const root = import.meta.dirname;

export default defineConfig({
  resolve: {
    // Matches the "@/convex/*" alias in convex/tsconfig.json, so Convex
    // modules resolve the same way under test as they do in the app.
    alias: [{ find: /^@\/convex\//, replacement: `${path.join(root, "convex")}/` }],
  },
  test: {
    environment: "edge-runtime",
    // Agent checkouts under .claude/worktrees are stale copies, not this repo.
    exclude: [...configDefaults.exclude, ".claude/worktrees/**"],
  },
});

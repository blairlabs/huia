/**
 * Starts the traits CLI in this node process, so no pnpm wrapper stays resident beside the MCP server
 * for the whole agent session. Agent MCP configs run `node scripts/traits-mcp.ts mcp`.
 *
 * A fresh checkout has no traits package yet, so this installs dependencies first, as `pnpm exec`
 * did. MCP speaks JSON-RPC on stdout, so the install logs to stderr. The traits package exports its
 * bin as `traits/bin`; agent-mcp-config.test.ts checks that it is the bin package.json declares.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

if (!existsSync(path.join(root, "node_modules/traits/package.json"))) {
  const install = spawnSync("pnpm", ["install", "--frozen-lockfile"], {
    cwd: root,
    stdio: ["ignore", process.stderr, process.stderr],
  });

  if (install.status !== 0) process.exit(install.status ?? 1);
}

await import("traits/bin");

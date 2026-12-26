import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

const ROOT = path.resolve(import.meta.dirname, "..");

const readRepoFile = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

const traitsServer = z.object({ command: z.string(), args: z.array(z.string()) });
const jsonMcpConfig = z.object({ mcpServers: z.object({ traits: traitsServer }) });

/** The traits bin as package.json declares it, relative to the repository root. */
function traitsBinPath() {
  const { bin } = z
    .object({ bin: z.object({ traits: z.string() }) })
    .parse(JSON.parse(readRepoFile("node_modules/traits/package.json")));

  return path.posix.join("node_modules/traits", bin.traits);
}

/**
 * Reads `command` and `args` from the `[mcp_servers.traits]` table of the Codex config. A TOML
 * array of basic strings on one line is also valid JSON, so both values parse as JSON.
 */
function codexTraitsServer() {
  const table = /\[mcp_servers\.traits\]\n(?<body>(?:[^[\n].*\n?)*)/u.exec(
    readRepoFile(".codex/config.toml"),
  )?.groups?.body;

  const command = /^command = (?<value>".*")$/mu.exec(table ?? "")?.groups?.value;
  const args = /^args = (?<value>\[.*\])$/mu.exec(table ?? "")?.groups?.value;

  return traitsServer.parse({
    command: command === undefined ? undefined : JSON.parse(command),
    args: args === undefined ? undefined : JSON.parse(args),
  });
}

/** Each agent starts the server with node directly, so no pnpm wrapper stays resident per session. */
describe("agent MCP configs", () => {
  const configs = {
    ".mcp.json": () => jsonMcpConfig.parse(JSON.parse(readRepoFile(".mcp.json"))).mcpServers.traits,
    ".agents/mcp_config.json": () =>
      jsonMcpConfig.parse(JSON.parse(readRepoFile(".agents/mcp_config.json"))).mcpServers.traits,
    ".pi/mcp.json": () =>
      jsonMcpConfig.parse(JSON.parse(readRepoFile(".pi/mcp.json"))).mcpServers.traits,
    ".codex/config.toml": codexTraitsServer,
  };

  it.each(Object.entries(configs))("%s starts the installed traits bin with node", (_, read) => {
    const bin = traitsBinPath();

    expect(read()).toEqual({ command: "node", args: [bin, "mcp"] });
    expect(existsSync(path.join(ROOT, bin))).toBe(true);
  });
});

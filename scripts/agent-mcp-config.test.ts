import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

const ROOT = path.resolve(import.meta.dirname, "..");

const readRepoFile = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

const traitsServer = z.object({ command: z.string(), args: z.array(z.string()) });
const jsonMcpConfig = z.object({ mcpServers: z.object({ traits: traitsServer }) });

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

/** Each agent starts the server through the node launcher, so no pnpm wrapper stays resident per session. */
describe("agent MCP configs", () => {
  const configs = {
    ".mcp.json": () => jsonMcpConfig.parse(JSON.parse(readRepoFile(".mcp.json"))).mcpServers.traits,
    ".agents/mcp_config.json": () =>
      jsonMcpConfig.parse(JSON.parse(readRepoFile(".agents/mcp_config.json"))).mcpServers.traits,
    ".pi/mcp.json": () =>
      jsonMcpConfig.parse(JSON.parse(readRepoFile(".pi/mcp.json"))).mcpServers.traits,
    ".codex/config.toml": codexTraitsServer,
  };

  it.each(Object.entries(configs))("%s starts traits through the node launcher", (_, read) => {
    expect(read()).toEqual({ command: "node", args: ["scripts/traits-mcp.ts", "mcp"] });
  });

  it("the launcher's traits/bin import is the bin package.json declares", () => {
    const { bin } = z
      .object({ bin: z.object({ traits: z.string() }) })
      .parse(JSON.parse(readRepoFile("node_modules/traits/package.json")));

    expect(createRequire(import.meta.url).resolve("traits/bin")).toBe(
      realpathSync(path.join(ROOT, "node_modules/traits", bin.traits)),
    );
  });
});

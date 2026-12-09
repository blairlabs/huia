import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { MCP_INSTRUCTIONS_ORG_NAME_MAX_CHARS } from "@/features/mcp/mcp-instructions";
import { createMcpTestHelper } from "@/features/mcp/mcp-test-helper";

const MCP_CONTEXT_BUDGET_CHARS = 28_000;
const MCP_INSTRUCTIONS_MAX_CHARS = 1024;

afterEach(() => {
  vi.unstubAllEnvs();
});

async function listAdminTools(orgName?: string) {
  const helper = await createMcpTestHelper();

  if (orgName !== undefined) {
    await helper.t.run(async (ctx) => {
      const org = await ctx.db.query("organizations").first();

      if (!org) throw new Error("Organisation not found");

      await ctx.db.patch("organizations", org._id, { name: orgName });
    });
  }

  const conn = await helper.connect({ role: "admin", scope: "read manage offline_access" });

  try {
    const { tools } = await conn.client.listTools();

    return { tools, instructions: conn.client.getInstructions() ?? "" };
  } finally {
    await conn.close();
  }
}

describe("MCP context budget", () => {
  it("keeps what an admin agent reads before its first call under the budget", async () => {
    const { tools, instructions } = await listAdminTools();
    const descriptions = tools.reduce((sum, tool) => sum + (tool.description ?? "").length, 0);

    const inputSchemas = tools.reduce(
      (sum, tool) => sum + JSON.stringify(tool.inputSchema).length,
      0,
    );

    const total = instructions.length + descriptions + inputSchemas;

    const measured = `instructions ${instructions.length}, descriptions ${descriptions}, input schemas ${inputSchemas}, total ${total}`;

    expect(
      instructions.length,
      `Instructions are over ${MCP_INSTRUCTIONS_MAX_CHARS} chars (${measured}). Most clients drop or cut them: move tool rules into that tool's description or schema.`,
    ).toBeLessThanOrEqual(MCP_INSTRUCTIONS_MAX_CHARS);

    expect(
      total,
      `MCP context is over budget (${measured}). Trim descriptions or schemas; never raise MCP_CONTEXT_BUDGET_CHARS, it only goes down.`,
    ).toBeLessThanOrEqual(MCP_CONTEXT_BUDGET_CHARS);
  });

  it("emits input schemas without the dialect, the safe-integer bound or minLength on ids", async () => {
    const { tools } = await listAdminTools();
    const emitted = JSON.stringify(tools.map((tool) => tool.inputSchema));
    const updateEvent = tools.find((tool) => tool.name === "update_event")?.inputSchema;

    expect(emitted).not.toContain("$schema");
    expect(emitted).not.toContain(String(Number.MAX_SAFE_INTEGER));
    expect(updateEvent?.properties?.eventId).toEqual({ type: "string" });
    expect(updateEvent?.properties?.name).toEqual({ type: "string", minLength: 1 });

    const idsWithMinLength = tools.flatMap((tool) =>
      Object.entries(tool.inputSchema.properties ?? {}).flatMap(([name, property]) =>
        name.endsWith("Id") && JSON.stringify(property).includes("minLength")
          ? [`${tool.name}.${name}`]
          : [],
      ),
    );

    expect(idsWithMinLength).toEqual([]);
  });

  it("cuts a long Organisation name so the instructions stay under the limit", async () => {
    const { instructions } = await listAdminTools(`Aotearoa ${"Community ".repeat(200)}Trust`);
    const orgName = /for (.*?)\. Event dates/u.exec(instructions)?.[1] ?? "";

    expect(instructions.length).toBeLessThanOrEqual(MCP_INSTRUCTIONS_MAX_CHARS);
    expect(Array.from(orgName).length).toBeLessThanOrEqual(MCP_INSTRUCTIONS_ORG_NAME_MAX_CHARS);
    expect(orgName).toMatch(/^Aotearoa Community .*…$/u);
  });
});

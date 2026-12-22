import type { StandardSchemaWithJSON } from "@modelcontextprotocol/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { createMcpTestHelper, preloadMcpTestModules } from "@/features/mcp/mcp-test-helper";
import {
  defineMcpTool,
  mcpToolSuccess,
  READ_TOOL_ANNOTATIONS,
} from "@/features/mcp/mcp-tool-helpers";

type GreetingInput = { readonly name: string };

type ValidateArgs = Parameters<StandardSchemaWithJSON<GreetingInput>["~standard"]["validate"]>;

class GreetingStandard {
  readonly version = 1;
  readonly vendor = "test";
  private readonly input = z.object({ name: z.string() });

  readonly jsonSchema = {
    input: () => ({
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: {
        name: { type: "string", default: { additionalProperties: true } },
        count: { type: "integer", maximum: Number.MAX_SAFE_INTEGER },
        additionalProperties: true,
      },
      additionalProperties: true,
    }),
    output: () => ({ type: "object" }),
  };

  validate(...[value]: ValidateArgs) {
    return this.input["~standard"].validate(value);
  }
}

const greetingInput: StandardSchemaWithJSON<GreetingInput> = {
  "~standard": new GreetingStandard(),
};

const greetTool = defineMcpTool({
  name: "greet",
  title: "Greet",
  description: "Greets a person.",
  scope: "read",
  permission: "org:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: greetingInput,
  outputSchema: z.object({ greeting: z.string() }),
  fallbackError: "Could not greet.",
  handler: async ({ name }) => await Promise.resolve(mcpToolSuccess({ greeting: `Hi ${name}` })),
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("defineMcpTool", () => {
  beforeAll(preloadMcpTestModules, 30_000);

  it("takes any Standard Schema with JSON Schema and removes noise only from schema nodes", async () => {
    const helper = await createMcpTestHelper();
    const { client, close } = await helper.connect({ extraTools: [greetTool] });

    try {
      const { tools } = await client.listTools();

      expect(tools.find(({ name }) => name === "greet")?.inputSchema).toEqual({
        type: "object",
        properties: {
          name: { type: "string", default: { additionalProperties: true } },
          count: { type: "integer" },
          additionalProperties: true,
        },
      });

      await expect(
        client.callTool({ name: "greet", arguments: { name: "Ana" } }),
      ).resolves.toMatchObject({ structuredContent: { greeting: "Hi Ana" } });
    } finally {
      await close();
    }
  });
});

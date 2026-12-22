import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { createMcpTestHelper, preloadMcpTestModules } from "@/features/mcp/mcp-test-helper";

const CODE_INPUT = {
  type: "string",
  description: "Letters, numbers, - and _ only.",
  minLength: 8,
  pattern: String.raw`^[\w-]+$`,
};

const TYPE_INPUT = { type: "string", enum: ["percent", "amount", "free"] };

const VALUE_INPUT = {
  type: "integer",
  description: "Whole percent, cents for amount, or 0 for free.",
  minimum: 0,
};

const ZOD_INPUT_SCHEMAS = {
  create_discount_code: {
    type: "object",
    properties: {
      eventId: { type: "string" },
      code: CODE_INPUT,
      type: TYPE_INPUT,
      value: { ...VALUE_INPUT, default: 0 },
      maxUses: { type: "integer", minimum: 1 },
      validFrom: { type: "number", description: "Epoch ms." },
      validUntil: { type: "number", description: "Epoch ms." },
      active: { type: "boolean", default: true },
    },
    required: ["eventId", "code", "type"],
  },
  update_discount_code: {
    type: "object",
    properties: {
      discountCodeId: { type: "string" },
      code: CODE_INPUT,
      type: TYPE_INPUT,
      value: VALUE_INPUT,
      maxUses: {
        anyOf: [{ type: "integer", minimum: 1 }, { type: "null" }],
        description: "null = unlimited.",
      },
      validFrom: { type: ["number", "null"], description: "Epoch ms." },
      validUntil: { type: ["number", "null"], description: "Epoch ms." },
      active: { type: "boolean" },
    },
    required: ["discountCodeId"],
  },
  set_discount_code_active: {
    type: "object",
    properties: { discountCodeId: { type: "string" }, active: { type: "boolean" } },
    required: ["discountCodeId", "active"],
  },
  delete_discount_code: {
    type: "object",
    properties: { discountCodeId: { type: "string" } },
    required: ["discountCodeId"],
  },
};

const NULLABLE_DATE_INPUT = {
  anyOf: [{ type: "number" }, { type: "null" }],
  description: "Epoch ms.",
};

const EFFECT_INPUT_SCHEMAS = {
  ...ZOD_INPUT_SCHEMAS,
  update_discount_code: {
    ...ZOD_INPUT_SCHEMAS.update_discount_code,
    properties: {
      ...ZOD_INPUT_SCHEMAS.update_discount_code.properties,
      validFrom: NULLABLE_DATE_INPUT,
      validUntil: NULLABLE_DATE_INPUT,
    },
  },
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Discount Code MCP tools", () => {
  beforeAll(preloadMcpTestModules, 30_000);

  it("sends assistants the input JSON Schema the Zod tools sent, apart from how a nullable date is written", async () => {
    const helper = await createMcpTestHelper();
    const { client, close } = await helper.connect();

    try {
      const { tools } = await client.listTools();

      const inputSchemas = Object.fromEntries(
        tools
          .filter(({ name }) => name in ZOD_INPUT_SCHEMAS)
          .map(({ name, inputSchema }) => [name, inputSchema]),
      );

      expect(inputSchemas).toEqual(EFFECT_INPUT_SCHEMAS);
    } finally {
      await close();
    }
  });
});

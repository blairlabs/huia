import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { asId } from "@/lib/ids";

import { discountCodeOutputSchema } from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  emptyStringAsUndefined,
  mcpToolError,
  mcpToolSuccess,
  type AnyMcpToolDefinition,
} from "@/features/mcp/mcp-tool-helpers";
import {
  nullableOptionalIntInput,
  nullableOptionalNumberInput,
  WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  WRITE_CREATE_ANNOTATIONS,
  WRITE_DELETE_ANNOTATIONS,
} from "@/features/mcp/mcp-write-tool-helpers";
import { discountCodeTypeSchema, DISCOUNT_CODE_PATTERN } from "@/shared/discount-codes";

const createDiscountCodeTool = defineMcpTool({
  name: "create_discount_code",
  title: "Create discount code",
  description:
    "Create a Discount Code for an Event (percent 1-100, fixed amount in cents, or free). Codes must be at least 8 characters and are stored uppercase.",
  scope: "manage",
  permission: "discounts:manage",
  annotations: WRITE_CREATE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    code: z
      .string()
      .trim()
      .min(1)
      .regex(DISCOUNT_CODE_PATTERN, "Code can only use letters, numbers, - and _")
      .describe("Discount Code string (at least 8 characters; letters, numbers, - and _ only)."),
    type: discountCodeTypeSchema.describe("Discount type: percent, amount, or free."),
    value: emptyStringAsUndefined(
      z
        .number()
        .int()
        .min(0)
        .default(0)
        .describe("Whole percent (1-100) for percent, cents for amount, or 0 for free."),
    ),
    maxUses: emptyStringAsUndefined(
      z.number().int().min(1).optional().describe("Optional maximum number of uses."),
    ),
    validFrom: emptyStringAsUndefined(
      z.number().optional().describe("Optional validity start timestamp in epoch ms."),
    ),
    validUntil: emptyStringAsUndefined(
      z.number().optional().describe("Optional validity end timestamp in epoch ms."),
    ),
    active: emptyStringAsUndefined(
      z.boolean().default(true).describe("Whether the Discount Code starts active (default true)."),
    ),
  }),
  outputSchema: discountCodeOutputSchema,
  fallbackError: "Could not create the discount code.",
  handler: async (
    { eventId, code, type, value, maxUses, validFrom, validUntil, active },
    { convex },
  ) => {
    const discountCodeId = await convex.mutation(api.discountCodes.create, {
      eventId: asId<"events">(eventId),
      code,
      type,
      value,
      maxUses,
      validFrom,
      validUntil,
      active,
    });

    const created = await convex.query(api.mcp.getDiscountCode, { id: discountCodeId });

    return created ? mcpToolSuccess(created) : mcpToolError("Discount code not found");
  },
});

const updateDiscountCodeTool = defineMcpTool({
  name: "update_discount_code",
  title: "Update discount code",
  description:
    "Update a Discount Code's code, type, value, usage cap, validity window, or active flag. Pass null to clear maxUses, validFrom, or validUntil.",
  scope: "manage",
  permission: "discounts:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    discountCodeId: z.string().min(1).describe("The Discount Code id."),
    code: emptyStringAsUndefined(
      z
        .string()
        .trim()
        .regex(DISCOUNT_CODE_PATTERN, "Code can only use letters, numbers, - and _")
        .optional()
        .describe("Updated code string (at least 8 characters; letters, numbers, - and _ only)."),
    ),
    type: emptyStringAsUndefined(
      discountCodeTypeSchema.optional().describe("Updated type: percent, amount, or free."),
    ),
    value: emptyStringAsUndefined(
      z.number().int().min(0).optional().describe("Updated discount value."),
    ),
    maxUses: nullableOptionalIntInput("Updated maximum uses, or null for unlimited.", 1),
    validFrom: nullableOptionalNumberInput(
      "Updated validity start timestamp in epoch ms, or null to clear.",
    ),
    validUntil: nullableOptionalNumberInput(
      "Updated validity end timestamp in epoch ms, or null to clear.",
    ),
    active: emptyStringAsUndefined(z.boolean().optional().describe("Updated active state.")),
  }),
  outputSchema: discountCodeOutputSchema,
  fallbackError: "Could not update the discount code.",
  handler: async (
    { discountCodeId, code, type, value, maxUses, validFrom, validUntil, active },
    { convex },
  ) => {
    const hasChanges =
      code !== undefined ||
      type !== undefined ||
      value !== undefined ||
      maxUses !== undefined ||
      validFrom !== undefined ||
      validUntil !== undefined ||
      active !== undefined;

    if (!hasChanges) {
      return mcpToolError("Provide at least one Discount Code field to update.");
    }

    await convex.mutation(api.discountCodes.update, {
      discountCodeId: asId<"discountCodes">(discountCodeId),
      code,
      type,
      value,
      maxUses,
      validFrom,
      validUntil,
      active,
    });

    const updated = await convex.query(api.mcp.getDiscountCode, { id: discountCodeId });

    return updated ? mcpToolSuccess(updated) : mcpToolError("Discount code not found");
  },
});

const setDiscountCodeActiveTool = defineMcpTool({
  name: "set_discount_code_active",
  title: "Activate or deactivate discount code",
  description: "Activate or deactivate a Discount Code.",
  scope: "manage",
  permission: "discounts:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    discountCodeId: z.string().min(1).describe("The Discount Code id."),
    active: z.boolean().describe("Set true to activate or false to deactivate."),
  }),
  outputSchema: discountCodeOutputSchema,
  fallbackError: "Could not update discount code availability.",
  handler: async ({ discountCodeId, active }, { convex }) => {
    await convex.mutation(api.discountCodes.toggleActive, {
      discountCodeId: asId<"discountCodes">(discountCodeId),
      active,
    });

    const updated = await convex.query(api.mcp.getDiscountCode, { id: discountCodeId });

    return updated ? mcpToolSuccess(updated) : mcpToolError("Discount code not found");
  },
});

const deleteDiscountCodeTool = defineMcpTool({
  name: "delete_discount_code",
  title: "Delete discount code",
  description: "Permanently delete a Discount Code.",
  scope: "manage",
  permission: "discounts:manage",
  annotations: WRITE_DELETE_ANNOTATIONS,
  inputSchema: z.object({
    discountCodeId: z.string().min(1).describe("The Discount Code id to delete."),
  }),
  outputSchema: z.object({
    discountCodeId: z.string(),
    deleted: z.literal(true),
  }),
  fallbackError: "Could not delete the discount code.",
  handler: async ({ discountCodeId }, { convex }) => {
    await convex.mutation(api.discountCodes.remove, {
      discountCodeId: asId<"discountCodes">(discountCodeId),
    });

    return mcpToolSuccess({ discountCodeId, deleted: true });
  },
});

export function buildDiscountCodeMcpTools(): AnyMcpToolDefinition[] {
  return [
    createDiscountCodeTool,
    updateDiscountCodeTool,
    setDiscountCodeActiveTool,
    deleteDiscountCodeTool,
  ];
}

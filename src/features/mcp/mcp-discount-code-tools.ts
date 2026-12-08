import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { asId } from "@/lib/ids";

import { discountCodeOutputSchema } from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  mcpToolError,
  mcpToolSuccess,
  type AnyMcpToolDefinition,
} from "@/features/mcp/mcp-tool-helpers";
import {
  WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  WRITE_CREATE_ANNOTATIONS,
  WRITE_DELETE_ANNOTATIONS,
} from "@/features/mcp/mcp-write-tool-helpers";
import { fromShared, withMcpDefault } from "@/features/mcp/mcp-shared-args";
import { createDiscountCodeArgs, updateDiscountCodeArgs } from "@/shared/discount-codes";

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
    code: fromShared(
      createDiscountCodeArgs,
      "code",
      "Discount Code string (letters, numbers, - and _ only).",
    ),
    type: fromShared(createDiscountCodeArgs, "type", "Discount type: percent, amount, or free."),
    value: withMcpDefault(
      fromShared(
        createDiscountCodeArgs,
        "value",
        "Whole percent (1-100) for percent, cents for amount, or 0 for free.",
      ),
      0,
    ),
    maxUses: fromShared(createDiscountCodeArgs, "maxUses", "Optional maximum number of uses."),
    validFrom: fromShared(
      createDiscountCodeArgs,
      "validFrom",
      "Optional validity start timestamp in epoch ms.",
    ),
    validUntil: fromShared(
      createDiscountCodeArgs,
      "validUntil",
      "Optional validity end timestamp in epoch ms.",
    ),
    active: withMcpDefault(
      fromShared(
        createDiscountCodeArgs,
        "active",
        "Whether the Discount Code starts active (default true).",
      ),
      true,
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
    code: fromShared(
      updateDiscountCodeArgs,
      "code",
      "Updated code string (letters, numbers, - and _ only).",
    ),
    type: fromShared(updateDiscountCodeArgs, "type", "Updated type: percent, amount, or free."),
    value: fromShared(updateDiscountCodeArgs, "value", "Updated discount value."),
    maxUses: fromShared(
      updateDiscountCodeArgs,
      "maxUses",
      "Updated maximum uses, or null for unlimited.",
    ),
    validFrom: fromShared(
      updateDiscountCodeArgs,
      "validFrom",
      "Updated validity start timestamp in epoch ms, or null to clear.",
    ),
    validUntil: fromShared(
      updateDiscountCodeArgs,
      "validUntil",
      "Updated validity end timestamp in epoch ms, or null to clear.",
    ),
    active: fromShared(updateDiscountCodeArgs, "active", "Updated active state."),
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

import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { asId } from "@/lib/ids";

import { discountCodeOutputSchema } from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  mcpToolError,
  mcpToolSuccess,
  type AnyMcpToolDefinition,
  mcpId,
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
    eventId: mcpId(),
    code: fromShared(createDiscountCodeArgs, "code", "Letters, numbers, - and _ only."),
    type: fromShared(createDiscountCodeArgs, "type"),
    value: withMcpDefault(
      fromShared(
        createDiscountCodeArgs,
        "value",
        "Whole percent, cents for amount, or 0 for free.",
      ),
      0,
    ),
    maxUses: fromShared(createDiscountCodeArgs, "maxUses"),
    validFrom: fromShared(createDiscountCodeArgs, "validFrom", "Epoch ms."),
    validUntil: fromShared(createDiscountCodeArgs, "validUntil", "Epoch ms."),
    active: withMcpDefault(fromShared(createDiscountCodeArgs, "active"), true),
  }),
  outputSchema: discountCodeOutputSchema,
  fallbackError: "Could not create the discount code.",
  ids: { eventId: "events" },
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
  description: "Update a Discount Code. null clears maxUses, validFrom or validUntil.",
  scope: "manage",
  permission: "discounts:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    discountCodeId: mcpId(),
    code: fromShared(updateDiscountCodeArgs, "code", "Letters, numbers, - and _ only."),
    type: fromShared(updateDiscountCodeArgs, "type"),
    value: fromShared(
      updateDiscountCodeArgs,
      "value",
      "Whole percent, cents for amount, or 0 for free.",
    ),
    maxUses: fromShared(updateDiscountCodeArgs, "maxUses", "null = unlimited."),
    validFrom: fromShared(updateDiscountCodeArgs, "validFrom", "Epoch ms."),
    validUntil: fromShared(updateDiscountCodeArgs, "validUntil", "Epoch ms."),
    active: fromShared(updateDiscountCodeArgs, "active"),
  }),
  outputSchema: discountCodeOutputSchema,
  fallbackError: "Could not update the discount code.",
  ids: { discountCodeId: "discountCodes" },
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
    discountCodeId: mcpId(),
    active: z.boolean(),
  }),
  outputSchema: discountCodeOutputSchema,
  fallbackError: "Could not update discount code availability.",
  ids: { discountCodeId: "discountCodes" },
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
    discountCodeId: mcpId(),
  }),
  outputSchema: z.object({
    discountCodeId: z.string(),
    deleted: z.literal(true),
  }),
  fallbackError: "Could not delete the discount code.",
  ids: { discountCodeId: "discountCodes" },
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

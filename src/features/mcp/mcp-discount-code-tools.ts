import { Effect, Schema } from "effect";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { asId } from "@/lib/ids";

import { discountCodeOutputSchema } from "@/features/mcp/mcp-schemas";
import { defineMcpTool, mcpToolError, mcpToolSuccess } from "@/features/mcp/mcp-tool-helpers";
import type { AnyMcpToolDefinition } from "@/features/mcp/mcp-tool-helpers";
import {
  WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  WRITE_CREATE_ANNOTATIONS,
  WRITE_DELETE_ANNOTATIONS,
} from "@/features/mcp/mcp-write-tool-helpers";
import { createDiscountCodeArgs, updateDiscountCodeArgs } from "@/shared/discount-code-args";

const { fields: createFields } = createDiscountCodeArgs;
const { fields: updateFields } = updateDiscountCodeArgs;

const VALUE_DESCRIPTION = "Whole percent, cents for amount, or 0 for free.";

function mcpInput<Input extends Schema.ConstraintDecoder<unknown>>(schema: Input) {
  return Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(schema));
}

const createDiscountCodeTool = defineMcpTool({
  name: "create_discount_code",
  title: "Create discount code",
  description:
    "Create a Discount Code for an Event (percent 1-100, fixed amount in cents, or free). Codes must be at least 8 characters and are stored uppercase.",
  scope: "manage",
  permission: "discounts:manage",
  annotations: WRITE_CREATE_ANNOTATIONS,
  inputSchema: mcpInput(
    Schema.Struct({
      ...createFields,
      eventId: Schema.String,
      code: createFields.code.pipe(
        Schema.annotateEncoded({ description: "Letters, numbers, - and _ only." }),
      ),
      value: createFields.value
        .annotate({ description: VALUE_DESCRIPTION, default: 0 })
        .pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
      validFrom: createFields.validFrom.annotate({ description: "Epoch ms." }),
      validUntil: createFields.validUntil.annotate({ description: "Epoch ms." }),
      active: createFields.active
        .annotate({ default: true })
        .pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
    }),
  ),
  outputSchema: discountCodeOutputSchema,
  fallbackError:
    "Could not create the discount code. It may have been created; check list_discount_codes before trying again.",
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

    return created
      ? mcpToolSuccess(created)
      : mcpToolError("Discount code not found. Check the id with list_discount_codes.");
  },
});

const updateDiscountCodeTool = defineMcpTool({
  name: "update_discount_code",
  title: "Update discount code",
  description: "Update a Discount Code. null clears maxUses, validFrom or validUntil.",
  scope: "manage",
  permission: "discounts:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: mcpInput(
    Schema.Struct({
      ...updateFields,
      discountCodeId: Schema.String,
      code: updateFields.code.pipe(
        Schema.annotateEncoded({ description: "Letters, numbers, - and _ only." }),
      ),
      value: updateFields.value.annotate({ description: VALUE_DESCRIPTION }),
      maxUses: updateFields.maxUses.annotate({ description: "null = unlimited." }),
      validFrom: updateFields.validFrom.annotate({ description: "Epoch ms." }),
      validUntil: updateFields.validUntil.annotate({ description: "Epoch ms." }),
    }),
  ),
  outputSchema: discountCodeOutputSchema,
  fallbackError:
    "Could not update the discount code. It may have changed; check list_discount_codes before trying again.",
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
      return mcpToolError("Provide at least one discount code field to update.");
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

    return updated
      ? mcpToolSuccess(updated)
      : mcpToolError("Discount code not found. Check the id with list_discount_codes.");
  },
});

const setDiscountCodeActiveTool = defineMcpTool({
  name: "set_discount_code_active",
  title: "Activate or deactivate discount code",
  description: "Activate or deactivate a Discount Code.",
  scope: "manage",
  permission: "discounts:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: mcpInput(Schema.Struct({ discountCodeId: Schema.String, active: Schema.Boolean })),
  outputSchema: discountCodeOutputSchema,
  fallbackError:
    "Could not update discount code availability. It may have changed; check list_discount_codes before trying again.",
  ids: { discountCodeId: "discountCodes" },
  handler: async ({ discountCodeId, active }, { convex }) => {
    await convex.mutation(api.discountCodes.toggleActive, {
      discountCodeId: asId<"discountCodes">(discountCodeId),
      active,
    });

    const updated = await convex.query(api.mcp.getDiscountCode, { id: discountCodeId });

    return updated
      ? mcpToolSuccess(updated)
      : mcpToolError("Discount code not found. Check the id with list_discount_codes.");
  },
});

const deleteDiscountCodeTool = defineMcpTool({
  name: "delete_discount_code",
  title: "Delete discount code",
  description: "Permanently delete a Discount Code.",
  scope: "manage",
  permission: "discounts:manage",
  annotations: WRITE_DELETE_ANNOTATIONS,
  inputSchema: mcpInput(Schema.Struct({ discountCodeId: Schema.String })),
  outputSchema: z.object({
    discountCodeId: z.string(),
    deleted: z.literal(true),
  }),
  fallbackError:
    "Could not delete the discount code. It may have been deleted; check list_discount_codes before trying again.",
  ids: { discountCodeId: "discountCodes" },
  handler: async ({ discountCodeId }, { convex }) => {
    await convex.mutation(api.discountCodes.remove, {
      discountCodeId: asId<"discountCodes">(discountCodeId),
    });

    return mcpToolSuccess({ discountCodeId, deleted: true });
  },
});

/** Returns the four Discount Code MCP tools for create, update, activate or deactivate, and delete, gated by manage scope and discounts:manage. */
export function buildDiscountCodeMcpTools(): AnyMcpToolDefinition[] {
  return [
    createDiscountCodeTool,
    updateDiscountCodeTool,
    setDiscountCodeActiveTool,
    deleteDiscountCodeTool,
  ];
}

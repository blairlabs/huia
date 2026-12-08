import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { asId } from "@/lib/ids";

import { waitlistEntryOutputSchema } from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  mcpToolError,
  mcpToolSuccess,
  type AnyMcpToolDefinition,
} from "@/features/mcp/mcp-tool-helpers";
import {
  importWaitlistResultOutputSchema,
  WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
  WRITE_UPDATE_OPEN_WORLD_ANNOTATIONS,
} from "@/features/mcp/mcp-write-tool-helpers";
import { fromShared } from "@/features/mcp/mcp-shared-args";
import { updateWaitlistEntryArgs } from "@/shared/waitlist";

const WAITLIST_IMPORT_LIMIT = 100;

const importWaitlistTool = defineMcpTool({
  name: "import_waitlist",
  title: "Import waitlist entries",
  description:
    "Import up to 100 Waitlist Entries for an Event. If the Event is Open and not Full, imported entries are queued for Waitlist open emails.",
  scope: "manage",
  permission: "waitlist:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    rows: z
      .array(
        z.object({
          name: z.string().describe("Person's name."),
          email: z.string().describe("Person's email address."),
        }),
      )
      .min(1)
      .max(WAITLIST_IMPORT_LIMIT)
      .describe(`Between 1 and ${WAITLIST_IMPORT_LIMIT} Waitlist Entry rows to import.`),
  }),
  outputSchema: importWaitlistResultOutputSchema,
  fallbackError: "Could not import waitlist entries.",
  handler: async ({ eventId, rows }, { convex }) => {
    const result = await convex.mutation(api.waitlist.importBatch, {
      eventId: asId<"events">(eventId),
      rows: rows.map((row, index) => ({
        rowNumber: index + 1,
        name: row.name,
        email: row.email,
      })),
    });

    return mcpToolSuccess(result);
  },
});

const updateWaitlistEntryTool = defineMcpTool({
  name: "update_waitlist_entry",
  title: "Update waitlist entry",
  description:
    "Update a Waitlist Entry's name or email. Changing the email resets notification state and may queue a Waitlist email if the Event is Open and not Full.",
  scope: "manage",
  permission: "waitlist:manage",
  annotations: WRITE_UPDATE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    entryId: z.string().min(1).describe("The Waitlist Entry id."),
    name: fromShared(updateWaitlistEntryArgs, "name", "Updated name."),
    email: fromShared(updateWaitlistEntryArgs, "email", "Updated email address."),
  }),
  outputSchema: waitlistEntryOutputSchema,
  fallbackError: "Could not update the waitlist entry.",
  handler: async ({ entryId, name, email }, { convex }) => {
    if (name === undefined && email === undefined) {
      return mcpToolError("Provide name or email to update.");
    }

    await convex.mutation(api.waitlist.update, {
      entryId: asId<"waitlistEntries">(entryId),
      name,
      email,
    });

    const updated = await convex.query(api.mcp.getWaitlistEntry, { id: entryId });

    return updated ? mcpToolSuccess(updated) : mcpToolError("Waitlist entry not found");
  },
});

const deleteWaitlistEntryTool = defineMcpTool({
  name: "delete_waitlist_entry",
  title: "Delete waitlist entry",
  description: "Permanently remove a Waitlist Entry from an Event.",
  scope: "manage",
  permission: "waitlist:manage",
  annotations: WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    entryId: z.string().min(1).describe("The Waitlist Entry id to delete."),
  }),
  outputSchema: z.object({
    entryId: z.string(),
    deleted: z.literal(true),
  }),
  fallbackError: "Could not delete the waitlist entry.",
  handler: async ({ entryId }, { convex }) => {
    await convex.mutation(api.waitlist.remove, {
      entryId: asId<"waitlistEntries">(entryId),
    });

    return mcpToolSuccess({ entryId, deleted: true });
  },
});

export function buildWaitlistMcpTools(): AnyMcpToolDefinition[] {
  return [importWaitlistTool, updateWaitlistEntryTool, deleteWaitlistEntryTool];
}

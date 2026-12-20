import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { asId } from "@/lib/ids";

import { checkInSessionSchema } from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  mcpToolError,
  mcpToolSuccess,
  optionalStringInput,
  READ_TOOL_ANNOTATIONS,
  mcpId,
} from "@/features/mcp/mcp-tool-helpers";
import type { AnyMcpToolDefinition } from "@/features/mcp/mcp-tool-helpers";
import {
  WRITE_CREATE_ANNOTATIONS,
  WRITE_DELETE_ANNOTATIONS,
  WRITE_UPDATE_ANNOTATIONS,
  WRITE_UPDATE_OPEN_WORLD_ANNOTATIONS,
} from "@/features/mcp/mcp-write-tool-helpers";
import { createCheckInSessionArgs, renameCheckInSessionArgs } from "@/shared/check-in-sessions";

const checkInSessionsStateOutputSchema = z.object({
  eventId: z.string(),
  sessionId: z.string().optional(),
  activeCheckInSessionId: z.string(),
  checkInSessions: z.array(checkInSessionSchema),
});

const doorListMatchOutputSchema = z.object({
  registrationId: z.string(),
  attendeeName: z.string(),
  attendeeEmail: z.string(),
  ticket: z
    .object({
      id: z.string(),
      restriction: z.object({ kind: z.enum(["suspended", "void"]) }).nullable(),
      activeSessionCheckedIn: z.boolean(),
    })
    .nullable(),
});

const createCheckInSessionTool = defineMcpTool({
  name: "create_check_in_session",
  title: "Create check-in session",
  description: "Add a new Check-in session to an Event.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_CREATE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    name: createCheckInSessionArgs.shape.name.describe("Defaults to the next numbered name."),
  }),
  outputSchema: checkInSessionsStateOutputSchema.extend({ sessionId: z.string() }),
  fallbackError:
    "Could not create the check-in session. It may have been created; fetch the event before trying again.",
  ids: { eventId: "events" },
  handler: async ({ eventId, name }, { convex }) => {
    const sessionId = await convex.mutation(api.events.checkInSessions.create, {
      eventId: asId<"events">(eventId),
      name,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    if (!event) return mcpToolError("Event not found. Check the id with list_events.");

    return mcpToolSuccess({
      eventId,
      sessionId,
      activeCheckInSessionId: event.activeCheckInSessionId,
      checkInSessions: event.checkInSessions,
    });
  },
});

const renameCheckInSessionTool = defineMcpTool({
  name: "rename_check_in_session",
  title: "Rename check-in session",
  description: "Rename an existing Check-in session on an Event.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_UPDATE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    sessionId: renameCheckInSessionArgs.shape.sessionId,
    name: renameCheckInSessionArgs.shape.name,
  }),
  outputSchema: checkInSessionsStateOutputSchema.extend({ sessionId: z.string() }),
  fallbackError: "Could not rename the check-in session. Try again.",
  ids: { eventId: "events" },
  handler: async ({ eventId, sessionId, name }, { convex }) => {
    await convex.mutation(api.events.checkInSessions.rename, {
      eventId: asId<"events">(eventId),
      sessionId,
      name,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    if (!event) return mcpToolError("Event not found. Check the id with list_events.");

    return mcpToolSuccess({
      eventId,
      sessionId,
      activeCheckInSessionId: event.activeCheckInSessionId,
      checkInSessions: event.checkInSessions,
    });
  },
});

const reorderCheckInSessionsTool = defineMcpTool({
  name: "reorder_check_in_sessions",
  title: "Reorder check-in sessions",
  description: "Reorder an Event's Check-in sessions.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_UPDATE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    sessionIds: z.array(mcpId()).min(1).describe("Every Check-in session id, in order."),
  }),
  outputSchema: checkInSessionsStateOutputSchema,
  fallbackError: "Could not reorder check-in sessions. Try again.",
  ids: { eventId: "events" },
  handler: async ({ eventId, sessionIds }, { convex }) => {
    await convex.mutation(api.events.checkInSessions.reorder, {
      eventId: asId<"events">(eventId),
      sessionIds,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    if (!event) return mcpToolError("Event not found. Check the id with list_events.");

    return mcpToolSuccess({
      eventId,
      activeCheckInSessionId: event.activeCheckInSessionId,
      checkInSessions: event.checkInSessions,
    });
  },
});

const activateCheckInSessionTool = defineMcpTool({
  name: "activate_check_in_session",
  title: "Activate check-in session",
  description: "Set which Check-in session is active for an Event.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_UPDATE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    sessionId: mcpId(),
  }),
  outputSchema: checkInSessionsStateOutputSchema,
  fallbackError: "Could not activate the check-in session. Try again.",
  ids: { eventId: "events" },
  handler: async ({ eventId, sessionId }, { convex }) => {
    await convex.mutation(api.events.checkInSessions.setActive, {
      eventId: asId<"events">(eventId),
      sessionId,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    if (!event) return mcpToolError("Event not found. Check the id with list_events.");

    return mcpToolSuccess({
      eventId,
      activeCheckInSessionId: event.activeCheckInSessionId,
      checkInSessions: event.checkInSessions,
    });
  },
});

const deleteCheckInSessionTool = defineMcpTool({
  name: "delete_check_in_session",
  title: "Delete check-in session",
  description: "Delete a Check-in session and its Check-ins. An Event must keep at least one.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_DELETE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    sessionId: mcpId(),
    expectedCheckedInCount: z
      .number()
      .int()
      .min(0)
      .describe(
        "This session's checkInSessions[].checkedInCount from fetch(event), not the Event's total checkedInCount.",
      ),
  }),
  outputSchema: checkInSessionsStateOutputSchema.extend({ sessionId: z.string() }),
  fallbackError:
    "Could not delete the check-in session. It may have been deleted; fetch the event before trying again.",
  ids: { eventId: "events" },
  handler: async ({ eventId, sessionId, expectedCheckedInCount }, { convex }) => {
    await convex.mutation(api.events.checkInSessions.remove, {
      eventId: asId<"events">(eventId),
      sessionId,
      expectedCheckedInCount,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    if (!event) return mcpToolError("Event not found. Check the id with list_events.");

    return mcpToolSuccess({
      eventId,
      sessionId,
      activeCheckInSessionId: event.activeCheckInSessionId,
      checkInSessions: event.checkInSessions,
    });
  },
});

const searchDoorListTool = defineMcpTool({
  name: "search_door_list",
  title: "Search door list",
  description:
    "Search an Event's Participants for Check-in by name, email, phone number or select answer (up to 20 matches).",
  scope: "read",
  permission: "check-in:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    query: z.string().min(1),
  }),
  outputSchema: z.object({
    items: z.array(doorListMatchOutputSchema),
  }),
  fallbackError: "Could not search the door list. Try again.",
  ids: { eventId: "events" },
  handler: async ({ eventId, query }, { convex }) => {
    const matches = await convex.query(api.registrations.searchForCheckIn, {
      eventId: asId<"events">(eventId),
      term: query,
    });

    return mcpToolSuccess({
      items: matches.map((match) => ({
        registrationId: match._id,
        attendeeName: match.attendeeName,
        attendeeEmail: match.attendeeEmail,
        ticket: match.ticket
          ? {
              id: match.ticket._id,
              restriction: match.ticket.restriction,
              activeSessionCheckedIn: match.ticket.activeSessionCheckedIn,
            }
          : null,
      })),
    });
  },
});

const checkInTool = defineMcpTool({
  name: "check_in",
  title: "Check in ticket",
  description: "Check in a Ticket for the Event's active Check-in session.",
  scope: "manage",
  permission: "check-in:perform",
  annotations: WRITE_UPDATE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    ticketId: mcpId("From search_door_list or fetch."),
    expectedSessionId: optionalStringInput("Fails if the active Check-in session has changed."),
  }),
  outputSchema: z.object({
    ticketId: z.string(),
    alreadyCheckedIn: z.boolean(),
    checkedInAt: z.number(),
    sessionId: z.string(),
    sessionName: z.string(),
    isMultiSession: z.boolean(),
  }),
  fallbackError:
    "Could not check in the ticket. It may have been checked in; check ticket.checkIns from fetch(registration) for the intended session, then retry only if needed with expectedSessionId set to that session's id.",
  ids: { eventId: "events", ticketId: "tickets" },
  handler: async ({ eventId, ticketId, expectedSessionId }, { convex }) => {
    const result = await convex.mutation(api.tickets.checkInByTicketId, {
      eventId: asId<"events">(eventId),
      ticketId: asId<"tickets">(ticketId),
      expectedSessionId,
    });

    return mcpToolSuccess({
      ticketId,
      ...result,
    });
  },
});

const undoCheckInTool = defineMcpTool({
  name: "undo_check_in",
  title: "Undo check-in",
  description: "Undo a Ticket's Check-in for the Event's active Check-in session.",
  scope: "manage",
  permission: "check-in:undo",
  annotations: WRITE_UPDATE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    ticketId: mcpId(),
    expectedSessionId: optionalStringInput("Fails if the active Check-in session has changed."),
  }),
  outputSchema: z.object({
    ticketId: z.string(),
    undone: z.boolean(),
  }),
  fallbackError:
    "Could not undo check-in. It may have been undone; check ticket.checkIns from fetch(registration) for the intended session, then retry only if needed with expectedSessionId set to that session's id.",
  ids: { ticketId: "tickets" },
  handler: async ({ ticketId, expectedSessionId }, { convex }) => {
    const { undone } = await convex.mutation(api.tickets.undoCheckIn, {
      ticketId: asId<"tickets">(ticketId),
      expectedSessionId,
    });

    return mcpToolSuccess({ ticketId, undone });
  },
});

/**
 * Build the MCP tools for creating, renaming, reordering, activating and deleting an Event's Check-in sessions.
 */
export function buildCheckInSessionMcpTools(): AnyMcpToolDefinition[] {
  return [
    createCheckInSessionTool,
    renameCheckInSessionTool,
    reorderCheckInSessionsTool,
    activateCheckInSessionTool,
    deleteCheckInSessionTool,
  ];
}

/**
 * Build the MCP tools for searching the door list, performing Check-in and undoing a Check-in.
 */
export function buildCheckInMcpTools(): AnyMcpToolDefinition[] {
  return [searchDoorListTool, checkInTool, undoCheckInTool];
}

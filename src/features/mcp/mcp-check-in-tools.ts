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
  type AnyMcpToolDefinition,
} from "@/features/mcp/mcp-tool-helpers";
import {
  WRITE_CREATE_ANNOTATIONS,
  WRITE_DELETE_ANNOTATIONS,
  WRITE_UPDATE_ANNOTATIONS,
  WRITE_UPDATE_OPEN_WORLD_ANNOTATIONS,
} from "@/features/mcp/mcp-write-tool-helpers";
import { fromShared } from "@/features/mcp/mcp-shared-args";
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
    eventId: z.string().min(1).describe("The Event id."),
    name: fromShared(
      createCheckInSessionArgs,
      "name",
      "Optional Check-in session name. Defaults to the next numbered session name.",
    ),
  }),
  outputSchema: checkInSessionsStateOutputSchema.extend({ sessionId: z.string() }),
  fallbackError: "Could not create the check-in session.",
  handler: async ({ eventId, name }, { convex }) => {
    const sessionId = await convex.mutation(api.events.checkInSessions.create, {
      eventId: asId<"events">(eventId),
      name,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    if (!event) return mcpToolError("Event not found");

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
    eventId: z.string().min(1).describe("The Event id."),
    sessionId: fromShared(renameCheckInSessionArgs, "sessionId", "The Check-in session id."),
    name: fromShared(renameCheckInSessionArgs, "name", "The new Check-in session name."),
  }),
  outputSchema: checkInSessionsStateOutputSchema.extend({ sessionId: z.string() }),
  fallbackError: "Could not rename the check-in session.",
  handler: async ({ eventId, sessionId, name }, { convex }) => {
    await convex.mutation(api.events.checkInSessions.rename, {
      eventId: asId<"events">(eventId),
      sessionId,
      name,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    if (!event) return mcpToolError("Event not found");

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
  description:
    "Reorder an Event's Check-in sessions. Pass every current Check-in session id in the desired order.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_UPDATE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    sessionIds: z.array(z.string().min(1)).min(1).describe("All Check-in session ids in order."),
  }),
  outputSchema: checkInSessionsStateOutputSchema,
  fallbackError: "Could not reorder check-in sessions.",
  handler: async ({ eventId, sessionIds }, { convex }) => {
    await convex.mutation(api.events.checkInSessions.reorder, {
      eventId: asId<"events">(eventId),
      sessionIds,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    if (!event) return mcpToolError("Event not found");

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
    eventId: z.string().min(1).describe("The Event id."),
    sessionId: z.string().min(1).describe("The Check-in session id to make active."),
  }),
  outputSchema: checkInSessionsStateOutputSchema,
  fallbackError: "Could not activate the check-in session.",
  handler: async ({ eventId, sessionId }, { convex }) => {
    await convex.mutation(api.events.checkInSessions.setActive, {
      eventId: asId<"events">(eventId),
      sessionId,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    if (!event) return mcpToolError("Event not found");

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
  description:
    "Delete a Check-in session and remove its Check-ins from Tickets. An Event must keep at least one live Check-in session. Pass expectedCheckedInCount from fetch(event) to confirm the current Check-in count.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_DELETE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    sessionId: z.string().min(1).describe("The Check-in session id to delete."),
    expectedCheckedInCount: z
      .number()
      .int()
      .min(0)
      .describe("Expected checkedInCount for this Check-in session."),
  }),
  outputSchema: checkInSessionsStateOutputSchema.extend({ sessionId: z.string() }),
  fallbackError: "Could not delete the check-in session.",
  handler: async ({ eventId, sessionId, expectedCheckedInCount }, { convex }) => {
    await convex.mutation(api.events.checkInSessions.remove, {
      eventId: asId<"events">(eventId),
      sessionId,
      expectedCheckedInCount,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    if (!event) return mcpToolError("Event not found");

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
    "Search an Event's Participants for Check-in by name, email, phone number, or select answer (up to 20 matches). Available to both Admins and Helpers.",
  scope: "read",
  permission: "check-in:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    query: z.string().min(1).describe("Search term to find Participants at the door."),
  }),
  outputSchema: z.object({
    items: z.array(doorListMatchOutputSchema),
  }),
  fallbackError: "Event not found",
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
  description:
    "Check in a Ticket for the Event's active Check-in session. Available to both Admins and Helpers.",
  scope: "manage",
  permission: "check-in:perform",
  annotations: WRITE_UPDATE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    ticketId: z.string().min(1).describe("The Ticket id from search_door_list or fetch."),
    expectedSessionId: optionalStringInput(
      "Optional expected active Check-in session id to guard against a session switch.",
    ),
  }),
  outputSchema: z.object({
    ticketId: z.string(),
    alreadyCheckedIn: z.boolean(),
    checkedInAt: z.number(),
    sessionId: z.string(),
    sessionName: z.string(),
    isMultiSession: z.boolean(),
  }),
  fallbackError: "Could not check in the ticket.",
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
  description:
    "Undo a Ticket's Check-in for the Event's active Check-in session. Available to both Admins and Helpers.",
  scope: "manage",
  permission: "check-in:undo",
  annotations: WRITE_UPDATE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    ticketId: z.string().min(1).describe("The Ticket id."),
    expectedSessionId: optionalStringInput(
      "Optional expected active Check-in session id to guard against a session switch.",
    ),
  }),
  outputSchema: z.object({
    ticketId: z.string(),
    undone: z.literal(true),
  }),
  fallbackError: "Could not undo check-in.",
  handler: async ({ ticketId, expectedSessionId }, { convex }) => {
    await convex.mutation(api.tickets.undoCheckIn, {
      ticketId: asId<"tickets">(ticketId),
      expectedSessionId,
    });

    return mcpToolSuccess({ ticketId, undone: true });
  },
});

export function buildCheckInSessionMcpTools(): AnyMcpToolDefinition[] {
  return [
    createCheckInSessionTool,
    renameCheckInSessionTool,
    reorderCheckInSessionsTool,
    activateCheckInSessionTool,
    deleteCheckInSessionTool,
  ];
}

export function buildCheckInMcpTools(): AnyMcpToolDefinition[] {
  return [searchDoorListTool, checkInTool, undoCheckInTool];
}

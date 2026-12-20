import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { isValidEventDateInput } from "@/lib/format";
import { asId } from "@/lib/ids";

import { eventDetailOutputSchema, eventStatusSchema } from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  mcpToolError,
  mcpToolSuccess,
  mcpId,
} from "@/features/mcp/mcp-tool-helpers";
import type { AnyMcpToolDefinition } from "@/features/mcp/mcp-tool-helpers";
import {
  EMPTY_STRING_CLEARS_MESSAGE,
  WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  WRITE_CREATE_ANNOTATIONS,
  WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
  emailsQueuedOutputSchemaDescribed,
} from "@/features/mcp/mcp-write-tool-helpers";
import { PLACE_ALTERNATIVES_LIMIT } from "@/shared/limits";
import {
  eventDateFromInput,
  eventTimeFromInput,
  TIME_OF_DAY_MESSAGE,
} from "@/shared/event-schedule";
import { createEventArgs, duplicateEventArgs, updateEventArgs } from "@/shared/events";
import { PUBLIC_EVENT_STATUSES } from "@/shared/event-status";
import { placeQuerySchema } from "@/shared/place-search";
import { plainTextToRichText } from "@/shared/rich-text-plain-text";

const placeResultOutputSchema = z.object({
  label: z.string(),
  latitude: z.number(),
  longitude: z.number(),
});

const EVENT_DAY_MESSAGE = "Enter a real date as YYYY-MM-DD";

function eventScheduleInput(
  pattern: RegExp,
  message: string,
  toStored: (value: string) => number | undefined,
) {
  return z
    .string()
    .regex(pattern, message)
    .transform((value, ctx) => {
      const stored = toStored(value);

      if (stored !== undefined) return stored;

      ctx.issues.push({ code: "custom", message, input: value });

      return z.NEVER;
    })
    .nullable()
    .optional();
}

const eventDayInput = eventScheduleInput(/^\d{4}-\d{2}-\d{2}$/u, EVENT_DAY_MESSAGE, (day) =>
  isValidEventDateInput(day) ? eventDateFromInput(day) : undefined,
);

const eventTimeInput = eventScheduleInput(
  /^(?:[01]\d|2[0-3]):[0-5]\d$/u,
  TIME_OF_DAY_MESSAGE,
  eventTimeFromInput,
);

const createEventTool = defineMcpTool({
  name: "create_event",
  title: "Create event",
  description:
    "Create a new Draft Event in the Organisation. Use update_event and set_event_location to configure details, then set_event_status to publish it.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_CREATE_ANNOTATIONS,
  inputSchema: z.object({
    name: createEventArgs.shape.name,
  }),
  outputSchema: eventDetailOutputSchema,
  fallbackError:
    "Could not create the event. It may have been created; check list_events before trying again.",
  handler: async ({ name }, { convex }) => {
    const eventId = await convex.mutation(api.events.edit.create, { name });
    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    return event
      ? mcpToolSuccess(event)
      : mcpToolError("Event not found. Check the id with list_events.");
  },
});

const updateEventTool = defineMcpTool({
  name: "update_event",
  title: "Update event",
  description:
    "Update an Event's details. Dates and times are in the Organisation's Time zone. Omit a field to leave it unchanged; null clears it. Set the Location with set_event_location.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    name: updateEventArgs.shape.name,
    description: z
      .string()
      .min(1, EMPTY_STRING_CLEARS_MESSAGE)
      .nullable()
      .optional()
      .describe(
        "Plain-text Event description (blank lines separate paragraphs). Pass null to clear.",
      ),
    slug: updateEventArgs.shape.slug.describe("Unique URL slug."),
    startDate: eventDayInput,
    endDate: eventDayInput,
    startTime: eventTimeInput,
    endTime: eventTimeInput,
    contactEmail: updateEventArgs.shape.contactEmail
      .unwrap()
      .unwrap()
      .min(1, EMPTY_STRING_CLEARS_MESSAGE)
      .nullable()
      .optional()
      .describe("Contact email for Participants."),
    ticketPriceCents: updateEventArgs.shape.ticketPriceCents.describe("0 = free."),
    allowMultipleRegistrationsPerEmail:
      updateEventArgs.shape.allowMultipleRegistrationsPerEmail.describe(
        "Allow several Registrations per email.",
      ),
    allowlistOnly: updateEventArgs.shape.allowlistOnly.describe(
      "Public sign-ups must be on the Allowlist.",
    ),
    capacity: updateEventArgs.shape.capacity.describe("0 = unlimited."),
    waitlistConfirmationText: updateEventArgs.shape.waitlistConfirmationText
      .unwrap()
      .unwrap()
      .min(1, EMPTY_STRING_CLEARS_MESSAGE)
      .nullable()
      .optional()
      .describe("Shown after someone joins the Waitlist. null restores the default."),
  }),
  outputSchema: eventDetailOutputSchema,
  fallbackError:
    "Could not update the event. It may have changed; fetch the event before trying again.",
  ids: { eventId: "events" },
  handler: async (
    {
      eventId,
      name,
      description,
      slug,
      startDate,
      endDate,
      startTime,
      endTime,
      contactEmail,
      ticketPriceCents,
      allowMultipleRegistrationsPerEmail,
      allowlistOnly,
      capacity,
      waitlistConfirmationText,
    },
    { convex },
  ) => {
    const hasChanges =
      name !== undefined ||
      description !== undefined ||
      slug !== undefined ||
      startDate !== undefined ||
      endDate !== undefined ||
      startTime !== undefined ||
      endTime !== undefined ||
      contactEmail !== undefined ||
      ticketPriceCents !== undefined ||
      allowMultipleRegistrationsPerEmail !== undefined ||
      allowlistOnly !== undefined ||
      capacity !== undefined ||
      waitlistConfirmationText !== undefined;

    if (!hasChanges) {
      return mcpToolError("Provide at least one event field to update.");
    }

    await convex.mutation(api.events.edit.update, {
      eventId: asId<"events">(eventId),
      name,
      description: description === undefined ? undefined : plainTextToRichText(description ?? ""),
      slug,
      startDate,
      endDate,
      startTime,
      endTime,
      contactEmail,
      ticketPriceCents,
      allowMultipleRegistrationsPerEmail,
      allowlistOnly,
      capacity,
      waitlistConfirmationText,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    return event
      ? mcpToolSuccess(event)
      : mcpToolError("Event not found. Check the id with list_events.");
  },
});

const duplicateEventTool = defineMcpTool({
  name: "duplicate_event",
  title: "Duplicate event",
  description:
    "Duplicate an Event into a new Draft Event, copying its details, Check-in sessions, Participant Fields, Discount Codes, and Badge Template without Registrations or Waitlist Entries.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_CREATE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    name: duplicateEventArgs.shape.name.describe("Name of the new Event."),
  }),
  outputSchema: eventDetailOutputSchema,
  fallbackError:
    "Could not duplicate the event. The copy may have been created; check list_events before trying again.",
  ids: { eventId: "events" },
  handler: async ({ eventId, name }, { convex }) => {
    const duplicatedId = await convex.mutation(api.events.edit.duplicate, {
      eventId: asId<"events">(eventId),
      name,
    });

    const event = await convex.query(api.mcp.getEvent, { id: duplicatedId });

    return event
      ? mcpToolSuccess(event)
      : mcpToolError("Event not found. Check the id with list_events.");
  },
});

const setEventStatusTool = defineMcpTool({
  name: "set_event_status",
  title: "Set event status",
  description:
    "Change an Event's status: draft -> waitlist|open, waitlist -> open, open -> closed, closed -> open. Opening an Event emails its Waitlist unless it is Full.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    from: eventStatusSchema.describe("The Event's current status."),
    status: z.enum(PUBLIC_EVENT_STATUSES),
  }),
  outputSchema: eventDetailOutputSchema.extend(
    emailsQueuedOutputSchemaDescribed(
      "Un-emailed Waitlist Entries; an estimate for very large Waitlists.",
    ).shape,
  ),
  fallbackError:
    "Could not change the event status. It may have changed; fetch the event before trying again.",
  ids: { eventId: "events" },
  handler: async ({ eventId, from, status }, { convex }) => {
    const { emailsQueued } = await convex.mutation(api.events.lifecycle.setStatus, {
      eventId: asId<"events">(eventId),
      from,
      status,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    return event
      ? mcpToolSuccess({ ...event, emailsQueued })
      : mcpToolError("Event not found. Check the id with list_events.");
  },
});

const deleteEventTool = defineMcpTool({
  name: "delete_event",
  title: "Delete event",
  description:
    "Permanently delete an Event and cascade-delete its Registrations, Tickets, Participant Fields, Waitlist Entries, Discount Codes, and Campaigns.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
  }),
  outputSchema: z.object({
    eventId: z.string(),
    deleting: z.literal(true),
  }),
  fallbackError:
    "Could not delete the event. It may be deleting; wait a moment, then check list_events to see whether it has gone before trying again.",
  ids: { eventId: "events" },
  handler: async ({ eventId }, { convex }) => {
    await convex.mutation(api.events.lifecycle.remove, {
      eventId: asId<"events">(eventId),
    });

    return mcpToolSuccess({ eventId, deleting: true });
  },
});

const setEventLocationTool = defineMcpTool({
  name: "set_event_location",
  title: "Set event location",
  description: `Set an Event's Location: look up query with Photon geocoding and pin the match, set location (and optionally latitude and longitude) directly, or remove it with clear: true. Returns the Event and up to ${PLACE_ALTERNATIVES_LIMIT} alternatives.`,
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    query: placeQuerySchema.optional().describe("Place to look up, e.g. 'Town Hall Wellington'."),
    location: updateEventArgs.shape.location
      .unwrap()
      .unwrap()
      .min(1, "Use clear: true to remove the location")
      .optional()
      .describe("Display name. With query, replaces the match's label but keeps its coordinates."),
    latitude: updateEventArgs.shape.latitude
      .unwrap()
      .unwrap()
      .optional()
      .describe("-90 to 90. Requires longitude and location; not with query."),
    longitude: updateEventArgs.shape.longitude
      .unwrap()
      .unwrap()
      .optional()
      .describe("-180 to 180. Requires latitude and location; not with query."),
    resultIndex: z
      .number()
      .int()
      .min(0)
      .max(PLACE_ALTERNATIVES_LIMIT - 1)
      .optional()
      .describe("Zero-based index into alternatives. Default 0."),
    clear: z.boolean().default(false),
  }),
  outputSchema: z.object({
    event: eventDetailOutputSchema,
    matchedPlace: placeResultOutputSchema.nullable(),
    alternatives: z.array(placeResultOutputSchema),
  }),
  fallbackError:
    "Could not update the event location. It may have changed; fetch the event before trying again.",
  ids: { eventId: "events" },
  handler: async (
    { eventId, query, location, latitude, longitude, resultIndex, clear },
    { convex },
  ) => {
    if (clear) {
      if (
        query !== undefined ||
        location !== undefined ||
        latitude !== undefined ||
        longitude !== undefined ||
        resultIndex !== undefined
      ) {
        return mcpToolError("Do not combine clear: true with query, location, or coordinates.");
      }

      await convex.mutation(api.events.edit.update, {
        eventId: asId<"events">(eventId),
        location: null,
      });

      const event = await convex.query(api.mcp.getEvent, { id: eventId });

      return event
        ? mcpToolSuccess({ event, matchedPlace: null, alternatives: [] })
        : mcpToolError("Event not found. Check the id with list_events.");
    }

    if (query !== undefined) {
      if (latitude !== undefined || longitude !== undefined) {
        return mcpToolError("Provide either query or explicit latitude and longitude, not both.");
      }

      const alternatives = (await convex.action(api.geocoding.search, { query })).slice(
        0,
        PLACE_ALTERNATIVES_LIMIT,
      );

      if (alternatives.length === 0) {
        return mcpToolError(
          "No matching locations found. Try another search or set location directly.",
        );
      }

      const index = resultIndex ?? 0;
      const chosen = alternatives[index];

      if (!chosen) {
        return mcpToolError(
          `resultIndex ${index} is out of range for ${alternatives.length} location match(es). Use 0 to ${alternatives.length - 1}.`,
        );
      }

      await convex.mutation(api.events.edit.update, {
        eventId: asId<"events">(eventId),
        location: location ?? chosen.label,
        latitude: chosen.latitude,
        longitude: chosen.longitude,
      });

      const event = await convex.query(api.mcp.getEvent, { id: eventId });

      return event
        ? mcpToolSuccess({ event, matchedPlace: chosen, alternatives })
        : mcpToolError("Event not found. Check the id with list_events.");
    }

    if (location !== undefined) {
      if (resultIndex !== undefined) {
        return mcpToolError("resultIndex can only be used together with query.");
      }

      await convex.mutation(api.events.edit.update, {
        eventId: asId<"events">(eventId),
        location,
        latitude,
        longitude,
      });

      const event = await convex.query(api.mcp.getEvent, { id: eventId });

      return event
        ? mcpToolSuccess({ event, matchedPlace: null, alternatives: [] })
        : mcpToolError("Event not found. Check the id with list_events.");
    }

    return mcpToolError(
      "Provide query to search for a place, location to set a name directly, or clear: true to remove the location.",
    );
  },
});

/**
 * Build the MCP tools for creating, updating, duplicating, changing the status of, or deleting Events and setting an Event's Location.
 */
export function buildEventMcpTools(): AnyMcpToolDefinition[] {
  return [
    createEventTool,
    updateEventTool,
    duplicateEventTool,
    setEventStatusTool,
    deleteEventTool,
    setEventLocationTool,
  ];
}

import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { asId } from "@/lib/ids";

import { eventDetailOutputSchema, eventStatusSchema } from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  mcpToolError,
  mcpToolSuccess,
  type AnyMcpToolDefinition,
} from "@/features/mcp/mcp-tool-helpers";
import {
  WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  WRITE_CREATE_ANNOTATIONS,
  WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
} from "@/features/mcp/mcp-write-tool-helpers";
import { PLACE_ALTERNATIVES_LIMIT } from "@/shared/limits";
import {
  EMPTY_STRING_CLEARS_MESSAGE,
  fromShared,
  rejectEmptyString,
  withoutNull,
} from "@/features/mcp/mcp-shared-args";
import { createEventArgs, duplicateEventArgs, updateEventArgs } from "@/shared/events";
import { placeQuerySchema } from "@/shared/place-search";
import { plainTextToRichText } from "@/shared/rich-text-plain-text";

const placeResultOutputSchema = z.object({
  label: z.string(),
  latitude: z.number(),
  longitude: z.number(),
});

const createEventTool = defineMcpTool({
  name: "create_event",
  title: "Create event",
  description:
    "Create a new Draft Event in the Organisation. Use update_event and set_event_location to configure details, then set_event_status to publish it.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_CREATE_ANNOTATIONS,
  inputSchema: z.object({
    name: fromShared(createEventArgs, "name", "The Event name."),
  }),
  outputSchema: eventDetailOutputSchema,
  fallbackError: "Could not create the event.",
  handler: async ({ name }, { convex }) => {
    const eventId = await convex.mutation(api.events.edit.create, { name });
    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    return event ? mcpToolSuccess(event) : mcpToolError("Event not found");
  },
});

const updateEventTool = defineMcpTool({
  name: "update_event",
  title: "Update event",
  description:
    "Update editable fields of an Event (name, plain-text description, slug, dates, times, contact email, Ticket price, Capacity, registration rules, and waitlist confirmation text). Pass null to clear nullable fields; omit a field to leave it unchanged. Use set_event_location to set or clear Location and map coordinates.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    name: fromShared(updateEventArgs, "name", "Updated Event name."),
    description: z
      .string()
      .min(1, EMPTY_STRING_CLEARS_MESSAGE)
      .nullable()
      .optional()
      .describe(
        "Plain-text Event description (blank lines separate paragraphs). Pass null to clear.",
      ),
    slug: fromShared(updateEventArgs, "slug", "Updated unique URL slug."),
    startDate: fromShared(
      updateEventArgs,
      "startDate",
      "UTC midnight epoch ms for the start calendar day in the Organisation's Time zone, or null to clear.",
    ),
    endDate: fromShared(
      updateEventArgs,
      "endDate",
      "UTC midnight epoch ms for the end calendar day in the Organisation's Time zone, or null to clear.",
    ),
    startTime: fromShared(
      updateEventArgs,
      "startTime",
      "Start time in minutes from midnight in the Organisation's Time zone, or null to clear.",
    ),
    endTime: fromShared(
      updateEventArgs,
      "endTime",
      "End time in minutes from midnight in the Organisation's Time zone, or null to clear.",
    ),
    contactEmail: rejectEmptyString(
      fromShared(
        updateEventArgs,
        "contactEmail",
        "Contact email for Participants, or null to clear.",
      ),
    ),
    ticketPriceCents: fromShared(
      updateEventArgs,
      "ticketPriceCents",
      "Ticket price in cents (0 for free, or at least the minimum paid price).",
    ),
    allowMultipleRegistrationsPerEmail: fromShared(
      updateEventArgs,
      "allowMultipleRegistrationsPerEmail",
      "Whether one email address can submit multiple Registrations.",
    ),
    allowlistOnly: fromShared(
      updateEventArgs,
      "allowlistOnly",
      "Whether public sign-ups require the Organisation Allowlist.",
    ),
    capacity: fromShared(updateEventArgs, "capacity", "Capacity limit (0 means unlimited)."),
    waitlistConfirmationText: rejectEmptyString(
      fromShared(
        updateEventArgs,
        "waitlistConfirmationText",
        "Custom message shown after someone joins the Waitlist, or null to restore the default.",
      ),
    ),
  }),
  outputSchema: eventDetailOutputSchema,
  fallbackError: "Could not update the event.",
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
      return mcpToolError("Provide at least one Event field to update.");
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

    return event ? mcpToolSuccess(event) : mcpToolError("Event not found");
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
    eventId: z.string().min(1).describe("The source Event id to duplicate."),
    name: fromShared(duplicateEventArgs, "name", "Name for the new duplicated Event."),
  }),
  outputSchema: eventDetailOutputSchema,
  fallbackError: "Could not duplicate the event.",
  handler: async ({ eventId, name }, { convex }) => {
    const duplicatedId = await convex.mutation(api.events.edit.duplicate, {
      eventId: asId<"events">(eventId),
      name,
    });

    const event = await convex.query(api.mcp.getEvent, { id: duplicatedId });

    return event ? mcpToolSuccess(event) : mcpToolError("Event not found");
  },
});

const setEventStatusTool = defineMcpTool({
  name: "set_event_status",
  title: "Set event status",
  description:
    "Transition an Event's status (draft -> waitlist or open; waitlist -> open; open -> closed; closed -> open). Moving an Event to open emails everyone on its Waitlist unless the Event is Full. Pass the Event's current status as from to prevent concurrent status conflicts.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    from: eventStatusSchema.describe("The Event's current status before this transition."),
    status: eventStatusSchema.describe("The target Event status."),
  }),
  outputSchema: eventDetailOutputSchema,
  fallbackError: "Could not change the event status.",
  handler: async ({ eventId, from, status }, { convex }) => {
    await convex.mutation(api.events.lifecycle.setStatus, {
      eventId: asId<"events">(eventId),
      from,
      status,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    return event ? mcpToolSuccess(event) : mcpToolError("Event not found");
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
    eventId: z.string().min(1).describe("The Event id to delete."),
  }),
  outputSchema: z.object({
    eventId: z.string(),
    deleting: z.literal(true),
  }),
  fallbackError: "Could not delete the event.",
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
  description:
    "Search for a Location with Photon geocoding and pin it on an Event, set a Location name (with optional latitude and longitude) directly, or clear the Event's Location with clear: true. Returns the updated Event along with any alternative geocoding matches.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    query: placeQuerySchema
      .optional()
      .describe(
        "Search query to look up a place and pin its coordinates (e.g. 'Town Hall Wellington').",
      ),
    location: withoutNull(
      rejectEmptyString(
        fromShared(
          updateEventArgs,
          "location",
          "Display Location name. When paired with query, overrides the matched place's label while keeping its coordinates.",
        ),
        "Use clear: true to remove the Location",
      ),
    ),
    latitude: withoutNull(
      fromShared(
        updateEventArgs,
        "latitude",
        "Explicit latitude (-90 to 90). Requires longitude and location; omit with query.",
      ),
    ),
    longitude: withoutNull(
      fromShared(
        updateEventArgs,
        "longitude",
        "Explicit longitude (-180 to 180). Requires latitude and location; omit with query.",
      ),
    ),
    resultIndex: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe(
        `Zero-based index into the returned list of up to ${PLACE_ALTERNATIVES_LIMIT} alternatives to select when using query (default 0).`,
      ),
    clear: z
      .boolean()
      .default(false)
      .describe("Set true to clear the Event's Location and map pin."),
  }),
  outputSchema: z.object({
    event: eventDetailOutputSchema,
    matchedPlace: placeResultOutputSchema.nullable(),
    alternatives: z.array(placeResultOutputSchema),
  }),
  fallbackError: "Could not update the event location.",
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
        : mcpToolError("Event not found");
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
          `resultIndex ${index} is out of range for ${alternatives.length} location match(es).`,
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
        : mcpToolError("Event not found");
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
        : mcpToolError("Event not found");
    }

    return mcpToolError(
      "Provide query to search for a place, location to set a name directly, or clear: true to remove the location.",
    );
  },
});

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

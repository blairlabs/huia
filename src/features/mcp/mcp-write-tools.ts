import { z } from "zod";
import { api } from "@/convex/_generated/api";
import {
  campaignDetailOutputSchema,
  checkInSessionSchema,
  discountCodeOutputSchema,
  eventDetailOutputSchema,
  eventStatusSchema,
  organizationOutputFromDoc,
  organizationOutputSchema,
  participantFieldOutputSchema,
  registrationOutputSchema,
  waitlistEntryOutputSchema,
} from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  emptyStringAsUndefined,
  mcpPaginationInputFields,
  mcpToolError,
  mcpToolSuccess,
  optionalStringInput,
  paginatedOutputSchema,
  READ_TOOL_ANNOTATIONS,
  toPaginatedOutput,
  type AnyMcpToolDefinition,
  type RequiredToolAnnotations,
} from "@/features/mcp/mcp-tool-helpers";
import { asId } from "@/lib/ids";
import { discountCodeTypeSchema } from "@/shared/discount-codes";
import { emailSuppressionMessage } from "@/shared/email-suppression";
import { ORGANIZATION_LINK_LIMIT } from "@/shared/limits";
import {
  organizationLinkPlatformSchema,
  organizationLinkSchema,
  publicDescriptionError,
  updateOrganizationArgs,
  updatePhoneCountryArgs,
  updateTimeZoneArgs,
  type OrganizationLink,
} from "@/shared/organizations";
import {
  participantAnswersSchema,
  type ParticipantAnswerInput,
} from "@/shared/participant-answers";
import {
  participantFieldFilledBySchema,
  participantFieldTypeSchema,
} from "@/shared/participant-fields";
import { disputeStatusSchema } from "@/shared/payment-disputes";
import { isPhoneAnswer } from "@/shared/phone";
import { randomToken } from "@/shared/random-token";
import { plainTextToRichText } from "@/shared/rich-text-plain-text";
import { sortOrderSchema } from "@/shared/table-page";

const REGISTRATION_IMPORT_LIMIT = 50;
const WAITLIST_IMPORT_LIMIT = 100;

const WRITE_CREATE_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

const WRITE_UPDATE_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const WRITE_UPDATE_OPEN_WORLD_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

const WRITE_ACTION_OPEN_WORLD_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
};

const WRITE_DELETE_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
};

const WRITE_DELETE_OPEN_WORLD_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
};

const placeResultOutputSchema = z.object({
  label: z.string(),
  latitude: z.number(),
  longitude: z.number(),
});

const importFailureOutputSchema = z.object({
  rowNumber: z.number(),
  email: z.string(),
  reason: z.string(),
});

const importResultOutputSchema = z.object({
  imported: z.number(),
  failed: z.array(importFailureOutputSchema),
});

const checkInSessionsStateOutputSchema = z.object({
  eventId: z.string(),
  sessionId: z.string().optional(),
  activeCheckInSessionId: z.string(),
  checkInSessions: z.array(checkInSessionSchema),
});

const participantFieldOptionToolInputSchema = z.object({
  id: optionalStringInput(
    "Option id (letters, digits, hyphens, underscores). Omit to generate a new id.",
  ),
  label: z.string().min(1).describe("Option label."),
});

const disputedTicketOutputSchema = z.object({
  checkoutId: z.string(),
  registrationId: z.string().nullable(),
  ticketId: z.string().nullable(),
  attendeeName: z.string(),
  attendeeEmail: z.string(),
  amountCents: z.number(),
  currency: z.string(),
  ticketRestriction: z.enum(["suspended", "void"]).nullable(),
  disputeStatus: disputeStatusSchema.nullable(),
  stripeDisputeId: z.string().nullable(),
  canDecide: z.boolean(),
  updatedAt: z.number(),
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

function normalizeFieldOptions(
  options: readonly { readonly id?: string; readonly label: string }[] | undefined,
): { id: string; label: string }[] | undefined {
  if (!options) return undefined;

  return options.map((option) => ({
    id: option.id ?? `opt_${randomToken(6)}`,
    label: option.label,
  }));
}

function nullableOptionalStringInput(description: string) {
  return emptyStringAsUndefined(z.string().nullable().optional().describe(description));
}

function nullableOptionalNumberInput(description: string) {
  return emptyStringAsUndefined(z.number().nullable().optional().describe(description));
}

function nullableOptionalIntInput(description: string, min?: number) {
  const base = min === undefined ? z.number().int() : z.number().int().min(min);

  return emptyStringAsUndefined(base.nullable().optional().describe(description));
}

const createEventTool = defineMcpTool({
  name: "create_event",
  title: "Create event",
  description:
    "Create a new Draft Event in the Organisation. Use update_event and set_event_location to configure details, then set_event_status to publish it.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_CREATE_ANNOTATIONS,
  inputSchema: z.object({
    name: z.string().min(1).describe("The Event name."),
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
    "Update editable fields of an Event (name, plain-text description, slug, dates, times, contact email, Ticket price, Capacity, registration rules, and waitlist confirmation text). Pass null to clear nullable fields; omit or pass empty string to leave unchanged. Use set_event_location to set or clear Location and map coordinates.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_UPDATE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    name: optionalStringInput("Updated Event name."),
    description: nullableOptionalStringInput(
      "Plain-text Event description (blank lines separate paragraphs). Pass null to clear.",
    ),
    slug: optionalStringInput("Updated unique URL slug."),
    startDate: nullableOptionalNumberInput(
      "UTC midnight epoch ms for the start calendar day in the Organisation's Time zone, or null to clear.",
    ),
    endDate: nullableOptionalNumberInput(
      "UTC midnight epoch ms for the end calendar day in the Organisation's Time zone, or null to clear.",
    ),
    startTime: nullableOptionalIntInput(
      "Start time in minutes from midnight (0 to 1439) in the Organisation's Time zone, or null to clear.",
      0,
    ),
    endTime: nullableOptionalIntInput(
      "End time in minutes from midnight (0 to 1439) in the Organisation's Time zone, or null to clear.",
      0,
    ),
    contactEmail: nullableOptionalStringInput("Contact email for Participants, or null to clear."),
    ticketPriceCents: emptyStringAsUndefined(
      z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Ticket price in cents (0 for free, or at least the minimum paid price)."),
    ),
    allowMultipleRegistrationsPerEmail: emptyStringAsUndefined(
      z
        .boolean()
        .optional()
        .describe("Whether one email address can submit multiple Registrations."),
    ),
    allowlistOnly: emptyStringAsUndefined(
      z
        .boolean()
        .optional()
        .describe("Whether public sign-ups require the Organisation Allowlist."),
    ),
    capacity: emptyStringAsUndefined(
      z.number().int().min(0).optional().describe("Capacity limit (0 means unlimited)."),
    ),
    waitlistConfirmationText: nullableOptionalStringInput(
      "Custom message shown after someone joins the Waitlist, or null to restore the default.",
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
    name: z.string().min(1).describe("Name for the new duplicated Event."),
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
  annotations: WRITE_DELETE_ANNOTATIONS,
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
  annotations: WRITE_UPDATE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    query: optionalStringInput(
      "Search query to look up a place and pin its coordinates (e.g. 'Town Hall Wellington').",
    ),
    location: optionalStringInput(
      "Display Location name. When paired with query, overrides the matched place's label while keeping its coordinates.",
    ),
    latitude: emptyStringAsUndefined(
      z
        .number()
        .optional()
        .describe(
          "Explicit latitude (-90 to 90). Requires longitude and location; omit with query.",
        ),
    ),
    longitude: emptyStringAsUndefined(
      z
        .number()
        .optional()
        .describe(
          "Explicit longitude (-180 to 180). Requires latitude and location; omit with query.",
        ),
    ),
    resultIndex: emptyStringAsUndefined(
      z
        .number()
        .int()
        .min(0)
        .optional()
        .describe(
          "Zero-based index of the geocoding result to select when using query (default 0).",
        ),
    ),
    clear: emptyStringAsUndefined(
      z.boolean().default(false).describe("Set true to clear the Event's Location and map pin."),
    ),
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

      const alternatives = await convex.action(api.geocoding.search, { query });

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

const createCheckInSessionTool = defineMcpTool({
  name: "create_check_in_session",
  title: "Create check-in session",
  description: "Add a new Check-in session to an Event.",
  scope: "manage",
  permission: "events:manage",
  annotations: WRITE_CREATE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    name: optionalStringInput(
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
    sessionId: z.string().min(1).describe("The Check-in session id."),
    name: z.string().min(1).describe("The new Check-in session name."),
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

const createParticipantFieldTool = defineMcpTool({
  name: "create_participant_field",
  title: "Create participant field",
  description:
    "Add a Participant Field (text, textarea, select, checkbox, or phone) to an Event's registration form. Select fields require at least one option.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_CREATE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    label: z.string().min(1).describe("Field label shown on the form."),
    type: participantFieldTypeSchema.describe(
      "Field type: text, textarea, select, checkbox, or phone.",
    ),
    required: emptyStringAsUndefined(
      z.boolean().default(false).describe("Whether Participants must answer this field."),
    ),
    filledBy: emptyStringAsUndefined(
      participantFieldFilledBySchema
        .default("participant")
        .describe("Who fills this field: participant or admin (defaults to participant)."),
    ),
    options: z
      .array(participantFieldOptionToolInputSchema)
      .optional()
      .describe("Dropdown options (required when type is select)."),
  }),
  outputSchema: participantFieldOutputSchema,
  fallbackError: "Could not create the participant field.",
  handler: async ({ eventId, label, type, required, filledBy, options }, { convex }) => {
    const fieldId = await convex.mutation(api.participantFields.create, {
      eventId: asId<"events">(eventId),
      label,
      type,
      required,
      filledBy,
      options: normalizeFieldOptions(options),
    });

    const field = await convex.query(api.mcp.getParticipantField, { id: fieldId });

    return field ? mcpToolSuccess(field) : mcpToolError("Field not found");
  },
});

const updateParticipantFieldTool = defineMcpTool({
  name: "update_participant_field",
  title: "Update participant field",
  description:
    "Update a Participant Field's label, type, required flag, filledBy, or options. When updating options, pass optionsRevision from list_participant_fields and keep existing option ids to preserve stored answers.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_UPDATE_ANNOTATIONS,
  inputSchema: z.object({
    fieldId: z.string().min(1).describe("The Participant Field id."),
    label: optionalStringInput("Updated field label."),
    type: emptyStringAsUndefined(
      participantFieldTypeSchema
        .optional()
        .describe("Updated field type (only changeable before answers exist)."),
    ),
    required: emptyStringAsUndefined(z.boolean().optional().describe("Updated required flag.")),
    filledBy: emptyStringAsUndefined(
      participantFieldFilledBySchema.optional().describe("Updated filledBy: participant or admin."),
    ),
    options: z
      .array(participantFieldOptionToolInputSchema)
      .optional()
      .describe("Updated active options list (requires optionsRevision)."),
    optionsRevision: emptyStringAsUndefined(
      z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Current optionsRevision from list_participant_fields when updating options."),
    ),
  }),
  outputSchema: participantFieldOutputSchema,
  fallbackError: "Could not update the participant field.",
  handler: async (
    { fieldId, label, type, required, filledBy, options, optionsRevision },
    { convex },
  ) => {
    const hasChanges =
      label !== undefined ||
      type !== undefined ||
      required !== undefined ||
      filledBy !== undefined ||
      options !== undefined;

    if (!hasChanges) {
      return mcpToolError("Provide at least one Participant Field property to update.");
    }

    await convex.mutation(api.participantFields.update, {
      fieldId: asId<"participantFields">(fieldId),
      label,
      type,
      required,
      filledBy,
      options: normalizeFieldOptions(options),
      optionsRevision,
    });

    const field = await convex.query(api.mcp.getParticipantField, { id: fieldId });

    return field ? mcpToolSuccess(field) : mcpToolError("Field not found");
  },
});

const archiveParticipantFieldTool = defineMcpTool({
  name: "archive_participant_field",
  title: "Archive participant field",
  description:
    "Archive a Participant Field so it is hidden from new Registrations while keeping existing stored answers.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_UPDATE_ANNOTATIONS,
  inputSchema: z.object({
    fieldId: z.string().min(1).describe("The Participant Field id to archive."),
  }),
  outputSchema: participantFieldOutputSchema,
  fallbackError: "Could not archive the participant field.",
  handler: async ({ fieldId }, { convex }) => {
    await convex.mutation(api.participantFields.archive, {
      fieldId: asId<"participantFields">(fieldId),
    });

    const field = await convex.query(api.mcp.getParticipantField, { id: fieldId });

    return field ? mcpToolSuccess(field) : mcpToolError("Field not found");
  },
});

const restoreParticipantFieldTool = defineMcpTool({
  name: "restore_participant_field",
  title: "Restore participant field",
  description: "Restore an archived Participant Field back to active status on the form.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_UPDATE_ANNOTATIONS,
  inputSchema: z.object({
    fieldId: z.string().min(1).describe("The archived Participant Field id to restore."),
  }),
  outputSchema: participantFieldOutputSchema,
  fallbackError: "Could not restore the participant field.",
  handler: async ({ fieldId }, { convex }) => {
    await convex.mutation(api.participantFields.restore, {
      fieldId: asId<"participantFields">(fieldId),
    });

    const field = await convex.query(api.mcp.getParticipantField, { id: fieldId });

    return field ? mcpToolSuccess(field) : mcpToolError("Field not found");
  },
});

const reorderParticipantFieldsTool = defineMcpTool({
  name: "reorder_participant_fields",
  title: "Reorder participant fields",
  description:
    "Reorder an Event's active Participant Fields. Pass every active Participant Field id in the desired order.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_UPDATE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    fieldIds: z
      .array(z.string().min(1))
      .min(1)
      .describe("All active Participant Field ids in the desired display order."),
  }),
  outputSchema: z.object({
    eventId: z.string(),
    fieldIds: z.array(z.string()),
  }),
  fallbackError: "Could not reorder participant fields.",
  handler: async ({ eventId, fieldIds }, { convex }) => {
    await convex.mutation(api.participantFields.reorder, {
      eventId: asId<"events">(eventId),
      fieldIds: fieldIds.map((fieldId) => asId<"participantFields">(fieldId)),
    });

    return mcpToolSuccess({ eventId, fieldIds });
  },
});

const importRegistrationsTool = defineMcpTool({
  name: "import_registrations",
  title: "Import registrations",
  description:
    "Import up to 50 Registrations for an Event (upserts by email when a single Registration matches). Optionally sends confirmation emails to newly created Registrations (defaults to false). Skips the Allowlist.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    rows: z
      .array(
        z.object({
          attendeeName: z.string().min(1).describe("Participant name."),
          attendeeEmail: z.string().min(1).describe("Participant email address."),
          answers: participantAnswersSchema
            .optional()
            .describe("Optional map of Participant Field id to answer value."),
        }),
      )
      .min(1)
      .max(REGISTRATION_IMPORT_LIMIT)
      .describe(`Between 1 and ${REGISTRATION_IMPORT_LIMIT} Registration rows to import.`),
    sendConfirmationEmails: emptyStringAsUndefined(
      z
        .boolean()
        .default(false)
        .describe("Whether to email Tickets to newly created Registrations (defaults to false)."),
    ),
  }),
  outputSchema: importResultOutputSchema,
  fallbackError: "Could not import registrations.",
  handler: async ({ eventId, rows, sendConfirmationEmails }, { convex }) => {
    const result = await convex.mutation(api.registrations.importBatch, {
      eventId: asId<"events">(eventId),
      rows: rows.map((row, index) => ({
        rowNumber: index + 1,
        attendeeName: row.attendeeName,
        attendeeEmail: row.attendeeEmail,
        answers: row.answers ?? {},
      })),
      sendConfirmationEmails,
    });

    return mcpToolSuccess(result);
  },
});

const updateRegistrationTool = defineMcpTool({
  name: "update_registration",
  title: "Update registration",
  description:
    "Update a Registration's Participant name, email, Participant Field answers (merged with existing answers; pass null for a field to clear it), or Check-in state.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_UPDATE_ANNOTATIONS,
  inputSchema: z.object({
    registrationId: z.string().min(1).describe("The Registration id."),
    attendeeName: optionalStringInput("Updated Participant name."),
    attendeeEmail: optionalStringInput("Updated Participant email address."),
    answers: participantAnswersSchema
      .optional()
      .describe(
        "Partial map of Participant Field id to answer value. Unspecified fields keep their current answers.",
      ),
    checkedIn: emptyStringAsUndefined(
      z
        .boolean()
        .optional()
        .describe(
          "Check-in state for the active Check-in session. Omit when using sessionCheckIns.",
        ),
    ),
    sessionCheckIns: z
      .record(z.string().min(1), z.boolean())
      .optional()
      .describe("Map of Check-in session id to Check-in state. Omit when using checkedIn."),
  }),
  outputSchema: registrationOutputSchema,
  fallbackError: "Could not update the registration.",
  handler: async (
    { registrationId, attendeeName, attendeeEmail, answers, checkedIn, sessionCheckIns },
    { convex },
  ) => {
    if (checkedIn !== undefined && sessionCheckIns !== undefined) {
      return mcpToolError("Provide either checkedIn or sessionCheckIns, not both.");
    }

    const hasChanges =
      attendeeName !== undefined ||
      attendeeEmail !== undefined ||
      answers !== undefined ||
      checkedIn !== undefined ||
      sessionCheckIns !== undefined;

    if (!hasChanges) {
      return mcpToolError("Provide at least one Registration field to update.");
    }

    const existing = await convex.query(api.mcp.getRegistration, { id: registrationId });

    if (!existing) return mcpToolError("Registration not found");

    const mergedAnswers: Record<string, ParticipantAnswerInput> = {};

    for (const [fieldId, entry] of Object.entries(existing.fieldValues)) {
      mergedAnswers[fieldId] = isPhoneAnswer(entry.value)
        ? { country: entry.value.country, text: entry.value.e164 }
        : entry.value;
    }

    if (answers) {
      for (const [fieldId, value] of Object.entries(answers)) {
        mergedAnswers[fieldId] = value;
      }
    }

    await convex.mutation(api.registrations.update, {
      registrationId: asId<"registrations">(registrationId),
      attendeeName: attendeeName ?? existing.attendeeName,
      attendeeEmail: attendeeEmail ?? existing.attendeeEmail,
      answers: mergedAnswers,
      checkedIn,
      sessionCheckIns,
    });

    const updated = await convex.query(api.mcp.getRegistration, { id: registrationId });

    return updated ? mcpToolSuccess(updated) : mcpToolError("Registration not found");
  },
});

const deleteRegistrationTool = defineMcpTool({
  name: "delete_registration",
  title: "Delete registration",
  description:
    "Permanently delete a Registration and its Ticket. Freeing a seat on a Full Open Event may email the Waitlist.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    registrationId: z.string().min(1).describe("The Registration id to delete."),
  }),
  outputSchema: z.object({
    registrationId: z.string(),
    deleted: z.literal(true),
  }),
  fallbackError: "Could not delete the registration.",
  handler: async ({ registrationId }, { convex }) => {
    await convex.mutation(api.registrations.remove, {
      registrationId: asId<"registrations">(registrationId),
    });

    return mcpToolSuccess({ registrationId, deleted: true });
  },
});

const resendConfirmationTool = defineMcpTool({
  name: "resend_confirmation",
  title: "Resend confirmation email",
  description: "Resend the confirmation email with Ticket link for a Registration.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    registrationId: z.string().min(1).describe("The Registration id."),
  }),
  outputSchema: z.object({
    registrationId: z.string(),
    status: z.literal("sent"),
  }),
  fallbackError: "Could not resend confirmation email.",
  handler: async ({ registrationId }, { convex }) => {
    const result = await convex.action(api.registrations.resendConfirmation, {
      registrationId: asId<"registrations">(registrationId),
    });

    switch (result.status) {
      case "sent":
        return mcpToolSuccess({ registrationId, status: "sent" });
      case "suppressed":
        return mcpToolError(emailSuppressionMessage(result.reason));
      case "missing":
        return mcpToolError("Registration not found");
    }
  },
});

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
          name: z.string().min(1).describe("Person's name."),
          email: z.string().min(1).describe("Person's email address."),
        }),
      )
      .min(1)
      .max(WAITLIST_IMPORT_LIMIT)
      .describe(`Between 1 and ${WAITLIST_IMPORT_LIMIT} Waitlist Entry rows to import.`),
  }),
  outputSchema: importResultOutputSchema,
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
    name: optionalStringInput("Updated name."),
    email: optionalStringInput("Updated email address."),
  }),
  outputSchema: waitlistEntryOutputSchema,
  fallbackError: "Could not update the waitlist entry.",
  handler: async ({ entryId, name, email }, { convex }) => {
    if (name === undefined && email === undefined) {
      return mcpToolError("Provide name or email to update.");
    }

    const existing = await convex.query(api.mcp.getWaitlistEntry, { id: entryId });

    if (!existing) return mcpToolError("Waitlist entry not found");

    await convex.mutation(api.waitlist.update, {
      entryId: asId<"waitlistEntries">(entryId),
      name: name ?? existing.name,
      email: email ?? existing.email,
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
  annotations: WRITE_DELETE_ANNOTATIONS,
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

const listDisputedTicketsTool = defineMcpTool({
  name: "list_disputed_tickets",
  title: "List disputed tickets",
  description:
    "List disputed Checkouts and their Tickets for an Event with cursor pagination, including whether each Suspended Ticket can now be restored or voided with decide_disputed_ticket.",
  scope: "read",
  permission: "participants:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    order: emptyStringAsUndefined(
      sortOrderSchema.default("desc").describe("Sort direction (asc or desc)."),
    ),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(disputedTicketOutputSchema),
  fallbackError: "Event not found",
  handler: async ({ eventId, order, limit, cursor }, { convex }) => {
    const page = await convex.query(api.checkouts.disputes.listPage, {
      eventId: asId<"events">(eventId),
      order,
      paginationOpts: { numItems: limit, cursor: cursor ?? null },
    });

    return mcpToolSuccess(toPaginatedOutput(page));
  },
});

const decideDisputedTicketTool = defineMcpTool({
  name: "decide_disputed_ticket",
  title: "Decide disputed ticket",
  description:
    "Restore or permanently void a Suspended Ticket after its Payment dispute has closed in the Organisation's favour. Sends a Ticket status email to the Participant, and voiding before the Event starts frees the seat.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    ticketId: z.string().min(1).describe("The Suspended Ticket id."),
    decision: z
      .enum(["restore", "void"])
      .describe("Whether to restore the Ticket to active or permanently void it."),
  }),
  outputSchema: z.object({
    ticketId: z.string(),
    decision: z.enum(["restore", "void"]),
    ticketStatus: z.enum(["active", "void"]),
  }),
  fallbackError: "Could not resolve the disputed ticket.",
  handler: async ({ ticketId, decision }, { convex }) => {
    await convex.mutation(api.checkouts.disputes.decideDisputedTicket, {
      ticketId: asId<"tickets">(ticketId),
      decision,
    });

    return mcpToolSuccess({
      ticketId,
      decision,
      ticketStatus: decision === "restore" ? "active" : "void",
    });
  },
});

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
    code: z.string().min(1).describe("Discount Code string (at least 8 characters)."),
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
      value: type === "free" ? 0 : value,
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
  annotations: WRITE_UPDATE_ANNOTATIONS,
  inputSchema: z.object({
    discountCodeId: z.string().min(1).describe("The Discount Code id."),
    code: optionalStringInput("Updated code string (at least 8 characters)."),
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
  annotations: WRITE_UPDATE_ANNOTATIONS,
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

const sendCampaignTool = defineMcpTool({
  name: "send_campaign",
  title: "Send or schedule campaign",
  description:
    "Send an email Campaign to all Participants of a published Event now, or schedule it for a future Unix epoch ms timestamp (within 1 year). Draft Events cannot send Campaigns.",
  scope: "manage",
  permission: "campaigns:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The published Event id."),
    subject: z.string().min(1).describe("Email subject line."),
    body: z
      .string()
      .min(1)
      .describe(
        "Plain-text email body (blank lines separate paragraphs; single newlines create line breaks). Supports template variables like {{ name }} and active Participant Field keys.",
      ),
    scheduledFor: emptyStringAsUndefined(
      z
        .number()
        .optional()
        .describe(
          "Optional future Unix epoch ms timestamp to schedule delivery; omit to send immediately.",
        ),
    ),
  }),
  outputSchema: campaignDetailOutputSchema,
  fallbackError: "Could not send the campaign.",
  handler: async ({ eventId, subject, body, scheduledFor }, { convex }) => {
    const campaignId = await convex.mutation(api.communications.campaigns.createAndSend, {
      eventId: asId<"events">(eventId),
      subject,
      body: plainTextToRichText(body),
      scheduledFor,
    });

    const campaign = await convex.query(api.mcp.getCampaign, { id: campaignId });

    return campaign ? mcpToolSuccess(campaign) : mcpToolError("Campaign not found");
  },
});

const cancelScheduledCampaignTool = defineMcpTool({
  name: "cancel_scheduled_campaign",
  title: "Cancel scheduled campaign",
  description: "Cancel a scheduled Campaign before it starts sending.",
  scope: "manage",
  permission: "campaigns:manage",
  annotations: WRITE_DELETE_ANNOTATIONS,
  inputSchema: z.object({
    campaignId: z.string().min(1).describe("The scheduled Campaign id to cancel."),
  }),
  outputSchema: campaignDetailOutputSchema,
  fallbackError: "Could not cancel the scheduled campaign.",
  handler: async ({ campaignId }, { convex }) => {
    await convex.mutation(api.communications.campaigns.cancelScheduled, {
      campaignId: asId<"emailCampaigns">(campaignId),
    });

    const campaign = await convex.query(api.mcp.getCampaign, { id: campaignId });

    return campaign ? mcpToolSuccess(campaign) : mcpToolError("Campaign not found");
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
  annotations: WRITE_UPDATE_ANNOTATIONS,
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
  annotations: WRITE_UPDATE_ANNOTATIONS,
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

const organizationLinkToolInputSchema = z.object({
  id: optionalStringInput(
    "Existing Organisation link id to keep/update, or omit to add a new link.",
  ),
  platform: organizationLinkPlatformSchema.describe(
    "Platform: website, instagram, x, linkedin, facebook, discord, tiktok, or email.",
  ),
  url: z.string().min(1).describe("Link https URL, or email address when platform is email."),
});

const updateOrganizationTool = defineMcpTool({
  name: "update_organization",
  title: "Update organisation",
  description:
    "Update the Organisation's name, plain-text public description, Time zone, Phone country, accent colour, Policy links (terms, privacy, refund), or ordered Organisation links. Pass null to clear publicDescription or a Policy link.",
  scope: "manage",
  permission: "org:manage",
  annotations: WRITE_UPDATE_ANNOTATIONS,
  inputSchema: z.object({
    name: optionalStringInput("Updated Organisation name."),
    publicDescription: nullableOptionalStringInput(
      "Plain-text public description (blank lines separate paragraphs), or null to clear.",
    ),
    timeZone: optionalStringInput("IANA Time zone identifier, e.g. Pacific/Auckland."),
    phoneCountry: optionalStringInput(
      "ISO 3166-1 alpha-2 Phone country code for phone numbers, e.g. NZ.",
    ),
    accentColor: optionalStringInput("Accent colour in #rrggbb hex format."),
    termsUrl: nullableOptionalStringInput("Event terms https URL, or null to clear."),
    privacyUrl: nullableOptionalStringInput("Privacy policy https URL, or null to clear."),
    refundPolicyUrl: nullableOptionalStringInput("Refund policy https URL, or null to clear."),
    links: z
      .array(organizationLinkToolInputSchema)
      .max(ORGANIZATION_LINK_LIMIT)
      .optional()
      .describe(
        `Complete ordered list of up to ${ORGANIZATION_LINK_LIMIT} Organisation links; replaces existing links when provided.`,
      ),
  }),
  outputSchema: organizationOutputSchema,
  fallbackError: "Could not update the organisation.",
  handler: async (
    {
      name,
      publicDescription,
      timeZone,
      phoneCountry,
      accentColor,
      termsUrl,
      privacyUrl,
      refundPolicyUrl,
      links,
    },
    { convex },
  ) => {
    const hasBrandingChanges =
      name !== undefined ||
      publicDescription !== undefined ||
      accentColor !== undefined ||
      termsUrl !== undefined ||
      privacyUrl !== undefined ||
      refundPolicyUrl !== undefined;

    if (
      !hasBrandingChanges &&
      timeZone === undefined &&
      phoneCountry === undefined &&
      links === undefined
    ) {
      return mcpToolError("Provide at least one Organisation field to update.");
    }

    const brandingCheck = updateOrganizationArgs.safeParse({
      name,
      accentColor,
      termsUrl,
      privacyUrl,
      refundPolicyUrl,
    });

    if (!brandingCheck.success) {
      return mcpToolError(
        brandingCheck.error.issues[0]?.message ?? "Invalid organisation settings.",
      );
    }

    const richPublicDescription =
      publicDescription === undefined ? undefined : plainTextToRichText(publicDescription ?? "");

    if (richPublicDescription !== undefined) {
      const descriptionIssue = publicDescriptionError(richPublicDescription);

      if (descriptionIssue) return mcpToolError(descriptionIssue);
    }

    if (timeZone !== undefined) {
      const tzCheck = updateTimeZoneArgs.safeParse({ timeZone });

      if (!tzCheck.success) {
        return mcpToolError(tzCheck.error.issues[0]?.message ?? "Choose a valid time zone.");
      }
    }

    let normalizedPhoneCountry: string | undefined;

    if (phoneCountry !== undefined) {
      const phoneCheck = updatePhoneCountryArgs.safeParse({ phoneCountry });

      if (!phoneCheck.success) {
        return mcpToolError(
          phoneCheck.error.issues[0]?.message ?? "Choose a supported phone country.",
        );
      }

      normalizedPhoneCountry = phoneCheck.data.phoneCountry;
    }

    let normalizedLinks: OrganizationLink[] | undefined;

    if (links !== undefined) {
      const seenIds = new Set<string>();
      const parsedLinks: OrganizationLink[] = [];

      for (const rawLink of links) {
        const id = rawLink.id ?? crypto.randomUUID();

        if (seenIds.has(id)) {
          return mcpToolError("Organisation links must have unique ids.");
        }

        seenIds.add(id);

        const parsedLink = organizationLinkSchema.safeParse({
          id,
          platform: rawLink.platform,
          url: rawLink.url,
        });

        if (!parsedLink.success) {
          return mcpToolError(parsedLink.error.issues[0]?.message ?? "Invalid organisation link.");
        }

        parsedLinks.push(parsedLink.data);
      }

      normalizedLinks = parsedLinks;
    }

    if (hasBrandingChanges) {
      await convex.mutation(api.organizations.updateBranding, {
        name,
        publicDescription: richPublicDescription,
        accentColor,
        termsUrl,
        privacyUrl,
        refundPolicyUrl,
      });
    }

    if (timeZone !== undefined) {
      await convex.mutation(api.organizations.updateTimeZone, { timeZone });
    }

    if (normalizedPhoneCountry !== undefined) {
      await convex.mutation(api.organizations.updatePhoneCountry, {
        phoneCountry: normalizedPhoneCountry,
      });
    }

    if (normalizedLinks !== undefined) {
      const currentOrg = await convex.query(api.organizations.get, {});
      const currentById = new Map(currentOrg.links.map((link) => [link.id, link]));
      const desiredIds = new Set(normalizedLinks.map((link) => link.id));

      for (const existingLink of currentOrg.links) {
        if (!desiredIds.has(existingLink.id)) {
          await convex.mutation(api.organizations.removeOrganizationLink, { id: existingLink.id });
        }
      }

      for (const link of normalizedLinks) {
        const existingLink = currentById.get(link.id);

        if (
          !existingLink ||
          existingLink.platform !== link.platform ||
          existingLink.url !== link.url
        ) {
          await convex.mutation(api.organizations.saveOrganizationLink, { link });
        }
      }

      const postSaveOrder = [
        ...currentOrg.links.filter((link) => desiredIds.has(link.id)).map((link) => link.id),
        ...normalizedLinks.filter((link) => !currentById.has(link.id)).map((link) => link.id),
      ];

      const desiredOrder = normalizedLinks.map((link) => link.id);

      if (postSaveOrder.some((id, index) => id !== desiredOrder[index])) {
        await convex.mutation(api.organizations.reorderOrganizationLinks, { ids: desiredOrder });
      }
    }

    const updated = await convex.query(api.organizations.get, {});

    return mcpToolSuccess(organizationOutputFromDoc(updated));
  },
});

export function buildWriteMcpTools(): AnyMcpToolDefinition[] {
  return [
    createEventTool,
    updateEventTool,
    duplicateEventTool,
    setEventStatusTool,
    deleteEventTool,
    setEventLocationTool,
    createCheckInSessionTool,
    renameCheckInSessionTool,
    reorderCheckInSessionsTool,
    activateCheckInSessionTool,
    deleteCheckInSessionTool,
    createParticipantFieldTool,
    updateParticipantFieldTool,
    archiveParticipantFieldTool,
    restoreParticipantFieldTool,
    reorderParticipantFieldsTool,
    importRegistrationsTool,
    updateRegistrationTool,
    deleteRegistrationTool,
    resendConfirmationTool,
    importWaitlistTool,
    updateWaitlistEntryTool,
    deleteWaitlistEntryTool,
    listDisputedTicketsTool,
    decideDisputedTicketTool,
    createDiscountCodeTool,
    updateDiscountCodeTool,
    setDiscountCodeActiveTool,
    deleteDiscountCodeTool,
    sendCampaignTool,
    cancelScheduledCampaignTool,
    searchDoorListTool,
    checkInTool,
    undoCheckInTool,
    updateOrganizationTool,
  ];
}

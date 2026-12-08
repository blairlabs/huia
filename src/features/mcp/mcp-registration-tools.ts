import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { asId } from "@/lib/ids";

import { participantFieldOutputSchema, registrationOutputSchema } from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  mcpToolError,
  mcpToolSuccess,
  type AnyMcpToolDefinition,
} from "@/features/mcp/mcp-tool-helpers";
import {
  importRegistrationsResultOutputSchema,
  WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  WRITE_CREATE_ANNOTATIONS,
  WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
  WRITE_UPDATE_ANNOTATIONS,
} from "@/features/mcp/mcp-write-tool-helpers";
import {
  fromShared,
  itemsFromShared,
  nonEmptyText,
  withMcpDefault,
} from "@/features/mcp/mcp-shared-args";
import { emailSuppressionMessage } from "@/shared/email-suppression";
import { participantAnswersSchema } from "@/shared/participant-answers";
import {
  createParticipantFieldArgs,
  participantFieldOptionInputSchema,
  updateParticipantFieldArgs,
} from "@/shared/participant-fields";
import { randomToken } from "@/shared/random-token";
import { updateRegistrationArgs } from "@/shared/registrations";

const REGISTRATION_IMPORT_LIMIT = 50;

const PARTICIPANT_FIELD_OPTION_LABEL_REQUIRED_MESSAGE =
  "Enter an option label, or leave the option out to remove it";

const participantFieldOptionToolInputFields = {
  id: participantFieldOptionInputSchema.shape.id
    .optional()
    .describe("Option id. Omit to generate a new id."),
  label: nonEmptyText(
    fromShared(participantFieldOptionInputSchema, "label", "Option label."),
    PARTICIPANT_FIELD_OPTION_LABEL_REQUIRED_MESSAGE,
  ),
};

function normalizeFieldOptions(
  options: readonly { readonly id?: string; readonly label: string }[] | undefined,
): { id: string; label: string }[] | undefined {
  if (!options) return undefined;

  return options.map((option) => ({
    id: option.id ?? `opt_${randomToken(6)}`,
    label: option.label,
  }));
}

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
    label: fromShared(createParticipantFieldArgs, "label", "Field label shown on the form."),
    type: fromShared(
      createParticipantFieldArgs,
      "type",
      "Field type: text, textarea, select, checkbox, or phone.",
    ),
    required: withMcpDefault(
      fromShared(
        createParticipantFieldArgs,
        "required",
        "Whether Participants must answer this field.",
      ),
      false,
    ),
    filledBy: fromShared(
      createParticipantFieldArgs,
      "filledBy",
      "Who fills this field: participant or admin (defaults to participant).",
    ),
    options: itemsFromShared(
      createParticipantFieldArgs,
      "options",
      participantFieldOptionToolInputFields,
      "Dropdown options (required when type is select).",
    ),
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
    label: fromShared(updateParticipantFieldArgs, "label", "Updated field label."),
    type: fromShared(
      updateParticipantFieldArgs,
      "type",
      "Updated field type (only changeable before answers exist).",
    ),
    required: fromShared(updateParticipantFieldArgs, "required", "Updated required flag."),
    filledBy: fromShared(
      updateParticipantFieldArgs,
      "filledBy",
      "Updated filledBy: participant or admin.",
    ),
    options: itemsFromShared(
      updateParticipantFieldArgs,
      "options",
      participantFieldOptionToolInputFields,
      "Updated active options list (requires optionsRevision).",
    ),
    optionsRevision: fromShared(
      updateParticipantFieldArgs,
      "optionsRevision",
      "Current optionsRevision from list_participant_fields when updating options.",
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
  annotations: WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    rows: z
      .array(
        z.object({
          attendeeName: z.string().describe("Participant name."),
          attendeeEmail: z.string().describe("Participant email address."),
          answers: participantAnswersSchema
            .optional()
            .describe(
              "Optional map of Participant Field id to answer value. Select answers accept an option id or label; phone answers accept a plain string read in the Organisation's country.",
            ),
        }),
      )
      .min(1)
      .max(REGISTRATION_IMPORT_LIMIT)
      .describe(`Between 1 and ${REGISTRATION_IMPORT_LIMIT} Registration rows to import.`),
    sendConfirmationEmails: z
      .boolean()
      .default(false)
      .describe("Whether to email Tickets to newly created Registrations (defaults to false)."),
  }),
  outputSchema: importRegistrationsResultOutputSchema,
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
    "Update a Registration's Participant name, email, Participant Field answers (only submitted fields are validated and updated; pass null for a field to clear it), or Check-in state.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    registrationId: z.string().min(1).describe("The Registration id."),
    attendeeName: fromShared(updateRegistrationArgs, "attendeeName", "Updated Participant name."),
    attendeeEmail: fromShared(
      updateRegistrationArgs,
      "attendeeEmail",
      "Updated Participant email address.",
    ),
    answers: fromShared(
      updateRegistrationArgs,
      "answers",
      "Partial map of Participant Field id to answer value. Unspecified fields keep their current answers. Select answers accept an option id or label; phone answers accept a plain string read in the Organisation's country.",
    ),
    checkedIn: fromShared(
      updateRegistrationArgs,
      "checkedIn",
      "Check-in state for the active Check-in session. Omit when using sessionCheckIns.",
    ),
    sessionCheckIns: fromShared(
      updateRegistrationArgs,
      "sessionCheckIns",
      "Map of Check-in session id to Check-in state. Omit when using checkedIn.",
    ),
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

    await convex.mutation(api.registrations.update, {
      registrationId: asId<"registrations">(registrationId),
      attendeeName,
      attendeeEmail,
      answers,
      partialAnswers: true,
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

export function buildRegistrationMcpTools(): AnyMcpToolDefinition[] {
  return [
    createParticipantFieldTool,
    updateParticipantFieldTool,
    archiveParticipantFieldTool,
    restoreParticipantFieldTool,
    reorderParticipantFieldsTool,
    importRegistrationsTool,
    updateRegistrationTool,
    deleteRegistrationTool,
    resendConfirmationTool,
  ];
}

export function buildDisputedTicketMcpTools(): AnyMcpToolDefinition[] {
  return [decideDisputedTicketTool];
}

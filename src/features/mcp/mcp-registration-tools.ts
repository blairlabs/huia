import { Data, Result } from "effect";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { asId } from "@/lib/ids";

import { participantFieldOutputSchema, registrationOutputSchema } from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  mcpToolError,
  mcpToolSuccess,
  mcpId,
} from "@/features/mcp/mcp-tool-helpers";
import type { AnyMcpToolDefinition } from "@/features/mcp/mcp-tool-helpers";
import {
  importRegistrationsResultOutputSchema,
  WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  WRITE_CREATE_ANNOTATIONS,
  WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
  WRITE_UPDATE_ANNOTATIONS,
  emailsQueuedOutputSchema,
} from "@/features/mcp/mcp-write-tool-helpers";
import { emailSuppressionMessage } from "@/shared/email-suppression";
import { MAX_PARTICIPANT_FIELDS } from "@/shared/limits";
import { phoneAnswerInputSchema, selectAnswerSchema } from "@/shared/participant-answers";
import type { ParticipantAnswerInput, ParticipantFieldKeyRef } from "@/shared/participant-answers";
import {
  createParticipantFieldArgs,
  participantFieldOptionInputSchema,
  updateParticipantFieldArgs,
} from "@/shared/participant-fields";
import { randomToken } from "@/shared/random-token";
import { updateRegistrationArgs } from "@/shared/registrations";
import { casesHandled } from "@/shared/defects";

const REGISTRATION_IMPORT_LIMIT = 50;

const MAX_FIELD_KEYS_IN_ERROR = 10;

type ParticipantAnswersByFieldId = Record<string, ParticipantAnswerInput>;

/** A Participant Field answered twice: under `firstKey` and again under `secondKey`. */
type DuplicateFieldAnswer = {
  readonly fieldKey: string;
  readonly firstKey: string;
  readonly secondKey: string;
};

/** Answers named a Participant Field the Event does not have, or answered one field more than once. */
export class ParticipantFieldKeysInvalid extends Data.TaggedError("ParticipantFieldKeysInvalid")<{
  readonly operation: "resolveParticipantAnswers";
  readonly reason: "UnknownOrDuplicateFieldKeys";
  readonly unknownKeys: readonly string[];
  readonly duplicates: readonly DuplicateFieldAnswer[];
  readonly activeFieldKeys: readonly string[];
  readonly message: string;
}> {}

function unknownFieldKeysMessage(unknownKeys: readonly string[], keys: readonly string[]): string {
  const unknown = unknownKeys.map((key) => `"${key}"`).join(", ");

  if (keys.length === 0) {
    return `Unknown participant field ${unknown}: this event has no active participant fields. Remove the unknown keys and keep any valid answer edits`;
  }

  const shown = keys.slice(0, MAX_FIELD_KEYS_IN_ERROR).join(", ");
  const more = keys.length > MAX_FIELD_KEYS_IN_ERROR ? ", …" : "";

  return `Unknown participant field ${unknown}. Valid keys: ${shown}${more}`;
}

/** Translates rejected answer keys into the MCP tool error the agent reads. */
export function participantFieldKeysMessage(error: ParticipantFieldKeysInvalid): string {
  switch (error.reason) {
    case "UnknownOrDuplicateFieldKeys": {
      const errors = error.duplicates.map(
        ({ fieldKey, firstKey, secondKey }) =>
          `Participant field "${fieldKey}" is answered twice, as "${firstKey}" and "${secondKey}"; answer it once`,
      );

      if (error.unknownKeys.length > 0) {
        errors.push(unknownFieldKeysMessage(error.unknownKeys, error.activeFieldKeys));
      }

      return errors.join("; ");
    }

    default:
      return casesHandled(error.reason, "Unknown participant field key failure reason");
  }
}

/**
 * Resolves answer keys by Participant Field key or ID to field IDs without validating answer values; a null field list passes answers through unchanged.
 *
 * @returns The answers keyed by field ID, or fails with `ParticipantFieldKeysInvalid` when a key names no field of the Event or two keys answer the same field.
 */
export function answersByParticipantFieldId(
  answers: ParticipantAnswersByFieldId,
  fields: readonly ParticipantFieldKeyRef[] | null,
): Result.Result<ParticipantAnswersByFieldId, ParticipantFieldKeysInvalid> {
  if (fields === null) return Result.succeed(answers);

  const fieldsByKey = new Map(fields.map((field) => [field.key, field]));
  const fieldsById = new Map(fields.map((field) => [field.id, field]));
  const namesByFieldId = new Map<string, string>();
  const resolved: ParticipantAnswersByFieldId = {};
  const unknownKeys: string[] = [];
  const duplicates: DuplicateFieldAnswer[] = [];

  for (const [keyOrId, answer] of Object.entries(answers)) {
    const field = fieldsByKey.get(keyOrId) ?? fieldsById.get(keyOrId);

    if (!field) {
      unknownKeys.push(keyOrId);
      continue;
    }

    const earlierName = namesByFieldId.get(field.id);

    if (earlierName !== undefined) {
      duplicates.push({ fieldKey: field.key, firstKey: earlierName, secondKey: keyOrId });
      continue;
    }

    namesByFieldId.set(field.id, keyOrId);
    resolved[field.id] = answer;
  }

  if (unknownKeys.length === 0 && duplicates.length === 0) return Result.succeed(resolved);

  return Result.fail(
    new ParticipantFieldKeysInvalid({
      operation: "resolveParticipantAnswers",
      reason: "UnknownOrDuplicateFieldKeys",
      unknownKeys,
      duplicates,
      activeFieldKeys: fields.flatMap((field) => (field.archived ? [] : [field.key])),
      message: `Unknown answer keys [${unknownKeys.join(", ")}]; keys answering a field twice [${duplicates.map(({ secondKey }) => secondKey).join(", ")}]`,
    }),
  );
}

const PARTICIPANT_FIELD_OPTION_LABEL_REQUIRED_MESSAGE =
  "Enter an option label, or leave the option out to remove it";

const participantFieldOptionToolInput = z.object({
  id: participantFieldOptionInputSchema.shape.id.optional().describe("Omit for a new option."),
  label: participantFieldOptionInputSchema.shape.label.min(
    1,
    PARTICIPANT_FIELD_OPTION_LABEL_REQUIRED_MESSAGE,
  ),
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

const createParticipantFieldTool = defineMcpTool({
  name: "create_participant_field",
  title: "Create participant field",
  description:
    "Add a Participant Field to an Event's registration form. Select fields need at least one option.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_CREATE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    label: createParticipantFieldArgs.shape.label,
    type: createParticipantFieldArgs.shape.type,
    required: createParticipantFieldArgs.shape.required.default(false),
    filledBy: createParticipantFieldArgs.shape.filledBy.describe("Defaults to participant."),
    options: z.array(participantFieldOptionToolInput).optional().describe("Required for select."),
  }),
  outputSchema: participantFieldOutputSchema,
  fallbackError:
    "Could not create the participant field. It may have been created; check list_participant_fields before trying again.",
  ids: { eventId: "events" },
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

    return field
      ? mcpToolSuccess(field)
      : mcpToolError("Participant field not found. Check the id with list_participant_fields.");
  },
});

const updateParticipantFieldTool = defineMcpTool({
  name: "update_participant_field",
  title: "Update participant field",
  description:
    "Update a Participant Field. To change options, pass optionsRevision from list_participant_fields and keep existing option ids so stored answers survive.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_UPDATE_ANNOTATIONS,
  inputSchema: z.object({
    fieldId: mcpId(),
    label: updateParticipantFieldArgs.shape.label,
    type: updateParticipantFieldArgs.shape.type.describe("Only before any answers exist."),
    required: updateParticipantFieldArgs.shape.required,
    filledBy: updateParticipantFieldArgs.shape.filledBy,
    options: z
      .array(participantFieldOptionToolInput)
      .optional()
      .describe("Active options; requires optionsRevision."),
    optionsRevision: updateParticipantFieldArgs.shape.optionsRevision.describe(
      "From list_participant_fields.",
    ),
  }),
  outputSchema: participantFieldOutputSchema,
  fallbackError:
    "Could not update the participant field. It may have changed; check its options and optionsRevision with list_participant_fields before trying again.",
  ids: { fieldId: "participantFields" },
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
      return mcpToolError("Provide at least one participant field property to update.");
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

    return field
      ? mcpToolSuccess(field)
      : mcpToolError("Participant field not found. Check the id with list_participant_fields.");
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
    fieldId: mcpId(),
  }),
  outputSchema: participantFieldOutputSchema,
  fallbackError: "Could not archive the participant field. Try again.",
  ids: { fieldId: "participantFields" },
  handler: async ({ fieldId }, { convex }) => {
    await convex.mutation(api.participantFields.archive, {
      fieldId: asId<"participantFields">(fieldId),
    });

    const field = await convex.query(api.mcp.getParticipantField, { id: fieldId });

    return field
      ? mcpToolSuccess(field)
      : mcpToolError("Participant field not found. Check the id with list_participant_fields.");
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
    fieldId: mcpId(),
  }),
  outputSchema: participantFieldOutputSchema,
  fallbackError: "Could not restore the participant field. Try again.",
  ids: { fieldId: "participantFields" },
  handler: async ({ fieldId }, { convex }) => {
    await convex.mutation(api.participantFields.restore, {
      fieldId: asId<"participantFields">(fieldId),
    });

    const field = await convex.query(api.mcp.getParticipantField, { id: fieldId });

    return field
      ? mcpToolSuccess(field)
      : mcpToolError("Participant field not found. Check the id with list_participant_fields.");
  },
});

const reorderParticipantFieldsTool = defineMcpTool({
  name: "reorder_participant_fields",
  title: "Reorder participant fields",
  description: "Reorder an Event's active Participant Fields.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_UPDATE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    fieldIds: z
      .array(mcpId())
      .min(1)
      .max(MAX_PARTICIPANT_FIELDS)
      .describe("Every active Participant Field id, in display order."),
  }),
  outputSchema: z.object({
    eventId: z.string(),
    fieldIds: z.array(z.string()),
  }),
  fallbackError: "Could not reorder participant fields. Try again.",
  ids: { eventId: "events", fieldIds: "participantFields" },
  handler: async ({ eventId, fieldIds }, { convex }) => {
    await convex.mutation(api.participantFields.reorder, {
      eventId: asId<"events">(eventId),
      fieldIds: fieldIds.map((fieldId) => asId<"participantFields">(fieldId)),
    });

    return mcpToolSuccess({ eventId, fieldIds });
  },
});

const mcpParticipantAnswersSchema = z.record(
  z.string(),
  z.union([z.string(), z.boolean(), z.null(), phoneAnswerInputSchema, selectAnswerSchema]),
);

const importRegistrationsTool = defineMcpTool({
  name: "import_registrations",
  title: "Import registrations",
  description:
    "Import Registrations into an Event, updating by email when exactly one Registration matches. Skips the Allowlist.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_DELETE_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    rows: z
      .array(
        z.object({
          attendeeName: z.string(),
          attendeeEmail: z.string(),
          answers: mcpParticipantAnswersSchema
            .optional()
            .describe(
              "Map of Participant Field key or id to answer. Select takes an option label or id; phone takes a plain number.",
            ),
        }),
      )
      .min(1)
      .max(REGISTRATION_IMPORT_LIMIT),
    sendConfirmationEmails: z
      .boolean()
      .default(false)
      .describe("Email Tickets to new Registrations."),
  }),
  outputSchema: importRegistrationsResultOutputSchema,
  fallbackError:
    "Could not import registrations. Some may have been imported; check list_registrations before trying again.",
  ids: { eventId: "events" },
  handler: async ({ eventId, rows, sendConfirmationEmails }, { convex }) => {
    const fields = rows.some((row) => row.answers !== undefined)
      ? await convex.query(api.mcp.participantFieldKeysForEvent, { eventId })
      : null;

    const importRows = [];

    for (const [index, row] of rows.entries()) {
      const answers = answersByParticipantFieldId(row.answers ?? {}, fields);

      if (Result.isFailure(answers)) {
        return mcpToolError(`Row ${index + 1}: ${participantFieldKeysMessage(answers.failure)}`);
      }

      importRows.push({
        rowNumber: index + 1,
        attendeeName: row.attendeeName,
        attendeeEmail: row.attendeeEmail,
        answers: answers.success,
      });
    }

    const result = await convex.mutation(api.registrations.importBatch, {
      eventId: asId<"events">(eventId),
      rows: importRows,
      sendConfirmationEmails,
    });

    return mcpToolSuccess(result);
  },
});

const updateRegistrationTool = defineMcpTool({
  name: "update_registration",
  title: "Update registration",
  description: "Update a Registration's Participant name, email, answers or Check-in state.",
  scope: "manage",
  permission: "participants:manage",
  annotations: WRITE_ACTION_OPEN_WORLD_ANNOTATIONS,
  inputSchema: z.object({
    registrationId: mcpId(),
    attendeeName: updateRegistrationArgs.shape.attendeeName,
    attendeeEmail: updateRegistrationArgs.shape.attendeeEmail,
    answers: mcpParticipantAnswersSchema
      .optional()
      .describe(
        "Map of Participant Field key or id to answer. Select takes an option label or id; phone takes a plain number. Only these fields change; null clears one.",
      ),
    checkedIn: updateRegistrationArgs.shape.checkedIn.describe(
      "For the active Check-in session. Not with sessionCheckIns.",
    ),
    sessionCheckIns: updateRegistrationArgs.shape.sessionCheckIns.describe(
      "Check-in session id to checked-in state. Not with checkedIn.",
    ),
  }),
  outputSchema: registrationOutputSchema,
  fallbackError:
    "Could not update the registration. It may have changed; fetch the registration before trying again.",
  ids: { registrationId: "registrations" },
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
      return mcpToolError("Provide at least one registration field to update.");
    }

    const answersById =
      answers === undefined
        ? undefined
        : answersByParticipantFieldId(
            answers,
            await convex.query(api.mcp.participantFieldKeysForRegistration, { registrationId }),
          );

    if (answersById !== undefined && Result.isFailure(answersById)) {
      return mcpToolError(participantFieldKeysMessage(answersById.failure));
    }

    await convex.mutation(api.registrations.update, {
      registrationId: asId<"registrations">(registrationId),
      attendeeName,
      attendeeEmail,
      answers: answersById?.success,
      partialAnswers: true,
      checkedIn,
      sessionCheckIns,
    });

    const updated = await convex.query(api.mcp.getRegistration, { id: registrationId });

    return updated
      ? mcpToolSuccess(updated)
      : mcpToolError("Registration not found. Check the id with list_registrations.");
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
    registrationId: mcpId(),
  }),
  outputSchema: z.object({
    registrationId: z.string(),
    deleted: z.literal(true),
  }),
  fallbackError:
    "Could not delete the registration. It may have been deleted; check list_registrations before trying again.",
  ids: { registrationId: "registrations" },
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
    registrationId: mcpId(),
  }),
  outputSchema: emailsQueuedOutputSchema.extend({
    registrationId: z.string(),
    status: z.enum(["queued", "sent"]),
  }),
  fallbackError:
    "Could not resend confirmation email. It may have been sent; ask whether the participant received it before trying again.",
  ids: { registrationId: "registrations" },
  handler: async ({ registrationId }, { convex }) => {
    const result = await convex.action(api.registrations.resendConfirmation, {
      registrationId: asId<"registrations">(registrationId),
    });

    switch (result.status) {
      case "sent":
        return mcpToolSuccess({ registrationId, status: result.handoff, emailsQueued: 1 });
      case "suppressed":
        return mcpToolError(emailSuppressionMessage(result.reason));
      case "missing":
        return mcpToolError("Registration not found. Check the id with list_registrations.");
      default:
        return casesHandled(result);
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
    ticketId: mcpId(),
    decision: z.enum(["restore", "void"]),
  }),
  outputSchema: z.object({
    ticketId: z.string(),
    decision: z.enum(["restore", "void"]),
    ticketStatus: z.enum(["active", "void"]),
  }),
  fallbackError:
    "Could not resolve the disputed ticket. It may have been resolved; check list_disputed_tickets before trying again.",
  ids: { ticketId: "tickets" },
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

/** Returns the Participant Field and Registration MCP tools, gated by manage scope and participants:manage. */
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

/** Returns the disputed Ticket resolution MCP tool for restoring or voiding a Suspended Ticket after the dispute is won and no other dispute on the Checkout blocks resolution, gated by manage scope and participants:manage. */
export function buildDisputedTicketMcpTools(): AnyMcpToolDefinition[] {
  return [decideDisputedTicketTool];
}

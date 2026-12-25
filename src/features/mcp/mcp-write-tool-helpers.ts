import { z } from "zod";
import type { RequiredToolAnnotations } from "@/features/mcp/mcp-tool-helpers";

/**
 * Validation message for optional text fields explaining that null clears the value and omission leaves it unchanged.
 */
export const EMPTY_STRING_CLEARS_MESSAGE =
  "Pass null to clear this field, or omit it to leave it unchanged";

/**
 * Report whether an update tool was given any field to change, from its argument values: omitted fields are `undefined`, while `null` clears a field.
 */
export function hasFieldToUpdate(values: readonly unknown[]): boolean {
  return values.some((value) => value !== undefined);
}

/**
 * MCP annotations for tools that create a new record and cannot be retried idempotently.
 */
export const WRITE_CREATE_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

/**
 * MCP annotations for idempotent updates to existing Huia records.
 */
export const WRITE_UPDATE_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/**
 * MCP annotations for idempotent updates that also reach an external service.
 */
export const WRITE_UPDATE_OPEN_WORLD_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

/**
 * MCP annotations for non-idempotent actions that reach an external service, such as sending email.
 */
export const WRITE_ACTION_OPEN_WORLD_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
};

/**
 * MCP annotations for destructive deletes confined to Huia records.
 */
export const WRITE_DELETE_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
};

/**
 * MCP annotations for destructive deletes that also affect an external service.
 */
export const WRITE_DELETE_OPEN_WORLD_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
};

const importFailureOutputSchema = z.object({
  rowNumber: z.number(),
  email: z.string(),
  reason: z.string(),
});

/**
 * Output schema exposing the number of emails queued by a write tool.
 */
export const emailsQueuedOutputSchema = z.object({ emailsQueued: z.number() });

/**
 * Build the `emailsQueued` output schema with a tool-specific description for the count.
 */
export function emailsQueuedOutputSchemaDescribed(description: string) {
  return z.object({ emailsQueued: z.number().describe(description) });
}

const importResultOutputSchema = emailsQueuedOutputSchema.extend({
  imported: z.number(),
  failed: z.array(importFailureOutputSchema),
});

const importCreatedRegistrationRowOutputSchema = z.object({
  rowNumber: z.number(),
  registrationId: z.string(),
  ticketId: z.string(),
});

const importUpdatedRegistrationRowOutputSchema = z.object({
  rowNumber: z.number(),
  registrationId: z.string(),
  ticketId: z.string().nullable(),
});

/**
 * Output schema for a Participant import reporting created and updated rows, failed rows, and emails queued.
 */
export const importRegistrationsResultOutputSchema = importResultOutputSchema.extend({
  created: z.array(importCreatedRegistrationRowOutputSchema),
  updated: z.array(importUpdatedRegistrationRowOutputSchema),
});

const importWaitlistRowOutputSchema = z.object({
  rowNumber: z.number(),
  waitlistEntryId: z.string(),
  notificationStatus: z.enum(["idle", "queued"]),
});

/**
 * Output schema for a Waitlist import reporting created rows, failed rows, and emails queued.
 */
export const importWaitlistResultOutputSchema = importResultOutputSchema.extend({
  created: z.array(importWaitlistRowOutputSchema),
});

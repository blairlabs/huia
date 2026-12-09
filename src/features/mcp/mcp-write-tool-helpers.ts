import { z } from "zod";
import type { RequiredToolAnnotations } from "@/features/mcp/mcp-tool-helpers";

export const EMPTY_STRING_CLEARS_MESSAGE =
  "Pass null to clear this field, or omit it to leave it unchanged";

export const WRITE_CREATE_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

export const WRITE_UPDATE_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export const WRITE_UPDATE_OPEN_WORLD_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

export const WRITE_ACTION_OPEN_WORLD_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
};

export const WRITE_DELETE_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
};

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

export const emailsQueuedOutputSchema = z.object({ emailsQueued: z.number() });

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

export const importRegistrationsResultOutputSchema = importResultOutputSchema.extend({
  created: z.array(importCreatedRegistrationRowOutputSchema),
  updated: z.array(importUpdatedRegistrationRowOutputSchema),
});

const importWaitlistRowOutputSchema = z.object({
  rowNumber: z.number(),
  waitlistEntryId: z.string(),
  notificationStatus: z.enum(["idle", "queued"]),
});

export const importWaitlistResultOutputSchema = importResultOutputSchema.extend({
  created: z.array(importWaitlistRowOutputSchema),
});

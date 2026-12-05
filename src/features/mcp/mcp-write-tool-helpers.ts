import { z } from "zod";
import {
  emptyStringAsUndefined,
  type RequiredToolAnnotations,
} from "@/features/mcp/mcp-tool-helpers";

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

export const importResultOutputSchema = z.object({
  imported: z.number(),
  failed: z.array(importFailureOutputSchema),
});

export function nullableOptionalStringInput(description: string) {
  return emptyStringAsUndefined(z.string().nullable().optional().describe(description));
}

export function nullableOptionalNumberInput(description: string) {
  return emptyStringAsUndefined(z.number().nullable().optional().describe(description));
}

export function nullableOptionalIntInput(description: string, min?: number) {
  const base = min === undefined ? z.number().int() : z.number().int().min(min);

  return emptyStringAsUndefined(base.nullable().optional().describe(description));
}

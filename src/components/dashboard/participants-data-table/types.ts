import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";

export type Registration = FunctionReturnType<typeof api.registrations.listForEvent>[number];
export type ParticipantField = FunctionReturnType<
  typeof api.participantFields.listForParticipantTable
>[number];
export type AnswerValue = string | boolean | null;

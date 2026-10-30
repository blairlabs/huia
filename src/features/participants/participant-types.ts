import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type RegistrationList = FunctionReturnType<typeof api.registrations.listForEvent>;

export type Registration = RegistrationList["rows"][number];

export type ParticipantField = FunctionReturnType<
  typeof api.participantFields.listForParticipantTable
>[number];

export type AnswerValue = string | boolean | null;

import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";

export type Registration = FunctionReturnType<
  typeof api.registrations.listForEvent
>["rows"][number];

export type ParticipantField = FunctionReturnType<
  typeof api.participantFields.listForParticipantTable
>[number];

export type AnswerValue = ParticipantAnswerValue;

import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type Registration = FunctionReturnType<typeof api.registrations.listPage>["page"][number];

export type ParticipantField = FunctionReturnType<
  typeof api.participantFields.listForParticipantTable
>[number];

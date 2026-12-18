import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

/** A Participant Registration as returned by the Participant list query, including its Ticket summary. */
export type Registration = FunctionReturnType<typeof api.registrations.listPage>["page"][number];

/** Participant Field row returned for the Participant table. */
export type ParticipantField = FunctionReturnType<
  typeof api.participantFields.listForParticipantTable
>[number];

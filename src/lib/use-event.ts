import { useParams } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

/** Resolve the event from the `:event` route param. */
export function useEvent() {
  const { event } = useParams({ strict: false }) as { event: string };
  const eventId = event as Id<"events">;
  const doc = useQuery(api.events.getById, { eventId });
  return { eventId, event: doc };
}

import type { Doc } from "@/convex/_generated/dataModel";
import type { EventSchedule } from "@/shared/event-schedule";

/** The fields of an Event that `EventsTable` renders, which the queries feeding that table send and nothing more. The counts are declared as numbers, not picked from the stored Event, so an Event whose counts could be missing fails typecheck instead of showing blanks. */
export type EventsTableEvent = Pick<Doc<"events">, "_id" | "name" | "status" | "capacity"> &
  EventSchedule & { registeredCount: number; heldCount: number; waitlistCount: number };

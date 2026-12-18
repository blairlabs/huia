import { z } from "zod";

/** Default dashboard page size and maximum for queries using `assertTablePageSize`. */
export const TABLE_PAGE_SIZE = 50;

/** Validate the ordering direction independently of the sort key, without supplying a default. */
export const sortOrderSchema = z.enum(["asc", "desc"]);

/** Validate Participant sort keys without enforcing the page query's registration-order requirement when filtering by Check-in. */
export const participantSortSchema = z.enum(["name", "email", "registered"]);

/** The Participant list sort key, with registration order based on creation time rather than Check-in time. */
export type ParticipantSort = z.infer<typeof participantSortSchema>;

/** Validate the Waitlist browse sort key; text search uses a separate query without a sort key. */
export const waitlistSortSchema = z.enum(["name", "email", "joined"]);

/** The Waitlist sort key, where join order follows entry creation rather than notification time. */
export type WaitlistSort = z.infer<typeof waitlistSortSchema>;

/** Validate a specific Check-in status; an omitted filter adds no constraint. */
export const checkInFilterSchema = z.enum(["checked-in", "not-checked-in"]);

/** A Check-in predicate used for the Event overall or for an individual Check-in session. */
export type CheckInFilter = z.infer<typeof checkInFilterSchema>;

/** Validate non-empty session keys and Check-in statuses without checking which sessions belong to the Event. */
export const sessionCheckInFilterSchema = z.record(z.string().min(1), checkInFilterSchema);

/** For multi-session Events, require Tickets to match all specified statuses for sessions still on the Event. */
export type SessionCheckInFilter = z.infer<typeof sessionCheckInFilterSchema>;

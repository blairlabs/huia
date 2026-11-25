import { z } from "zod";

export const TABLE_PAGE_SIZE = 50;

export const sortOrderSchema = z.enum(["asc", "desc"]);

export const participantSortSchema = z.enum(["name", "email", "registered"]);

export type ParticipantSort = z.infer<typeof participantSortSchema>;

export const waitlistSortSchema = z.enum(["name", "email", "joined"]);

export type WaitlistSort = z.infer<typeof waitlistSortSchema>;

export const checkInFilterSchema = z.enum(["checked-in", "not-checked-in"]);

export type CheckInFilter = z.infer<typeof checkInFilterSchema>;

export const sessionCheckInFilterSchema = z.record(z.string().min(1), checkInFilterSchema);

export type SessionCheckInFilter = z.infer<typeof sessionCheckInFilterSchema>;

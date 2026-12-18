import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import { isValidEmail } from "@/shared/email";
import { EVENT_DAY_MS, eventTimeOfDaySchema } from "@/shared/event-schedule";
import { formatPrice } from "@/shared/money";
import {
  EVENT_LOCATION_MAX_CHARS,
  MAX_EVENT_CAPACITY,
  MIN_CHARGE_CENTS,
  WAITLIST_CONFIRMATION_TEXT_MAX_CHARS,
} from "@/shared/limits";

/** Trims an Event name and rejects it if only whitespace remains. */
export const eventNameSchema = z.string().trim().min(1, "Name is required");

/** Checks that an Event slug is non-empty after trimming, leaving site-wide uniqueness to the update. */
export const eventSlugSchema = z.string().trim().min(1, "URL slug is required");

/** Accepts a valid contact email or a blank value to clear it, after trimming. */
export const eventContactEmailSchema = z
  .string()
  .trim()
  .refine((email) => email === "" || isValidEmail(email), "Enter a valid contact email");

/** Trims and limits the optional location name independently of its map coordinates. */
export const eventLocationSchema = z
  .string()
  .trim()
  .max(
    EVENT_LOCATION_MAX_CHARS,
    `Location must be ${EVENT_LOCATION_MAX_CHARS} characters or fewer`,
  );

/** Enforces the character limit on custom Waitlist confirmation copy, counting whitespace as supplied. */
export const waitlistConfirmationTextSchema = z
  .string()
  .max(
    WAITLIST_CONFIRMATION_TEXT_MAX_CHARS,
    `Confirmation text must be ${WAITLIST_CONFIRMATION_TEXT_MAX_CHARS} characters or fewer`,
  );

/** Fallback confirmation for joining the Waitlist before registration opens. */
export const DEFAULT_WAITLIST_CONFIRMATION_TEXT =
  "You're on the waitlist. We'll email you when registration opens.";

/** Fallback confirmation for joining the Waitlist when an Open Event is Full. */
export const DEFAULT_FULL_WAITLIST_CONFIRMATION_TEXT =
  "You're on the waitlist. We'll email you if a spot opens.";

/** Shared validation copy showing the minimum charge as a formatted ticket price. */
export const PAID_TICKET_PRICE_MESSAGE = `Paid tickets must be at least ${formatPrice(MIN_CHARGE_CENTS)}`;

/** Accepts a paid ticket price in whole cents at or above the minimum charge. */
export const paidTicketPriceCentsSchema = z
  .int("Enter the ticket price in whole cents")
  .min(MIN_CHARGE_CENTS, PAID_TICKET_PRICE_MESSAGE);

/** Accepts zero for free registration or a whole-cent price at or above the minimum charge. */
export const ticketPriceCentsSchema = z
  .int("Enter the ticket price in whole cents")
  .min(0, "Ticket price cannot be negative")
  .refine((cents) => cents === 0 || cents >= MIN_CHARGE_CENTS, PAID_TICKET_PRICE_MESSAGE)
  .meta({ anyOf: [{ const: 0 }, { minimum: MIN_CHARGE_CENTS }] });

const CAPACITY_LIMIT_MESSAGE = `Enter a whole number from 1 to ${MAX_EVENT_CAPACITY}`;

/** Accepts a positive whole Participant count up to the maximum Capacity, excluding unlimited. */
export const capacityLimitSchema = z
  .int(CAPACITY_LIMIT_MESSAGE)
  .min(1, CAPACITY_LIMIT_MESSAGE)
  .max(MAX_EVENT_CAPACITY, CAPACITY_LIMIT_MESSAGE);

const EVENT_CAPACITY_MESSAGE = `Capacity must be 0 (unlimited) or a whole number from 1 to ${MAX_EVENT_CAPACITY}`;

/** Accepts a positive whole Participant count up to the maximum Capacity, or zero for unlimited. */
export const eventCapacitySchema = z
  .number()
  .min(0, { error: EVENT_CAPACITY_MESSAGE, abort: true })
  .max(MAX_EVENT_CAPACITY, { error: EVENT_CAPACITY_MESSAGE, abort: true })
  .int(EVENT_CAPACITY_MESSAGE);

function eventDaySchema(field: "startDate" | "endDate") {
  return z.int().multipleOf(EVENT_DAY_MS, `${field} must be a calendar day at UTC midnight`);
}

/** Validates the name needed to create a Draft Event with default settings. */
export const createEventArgs = z.object({ name: eventNameSchema });

/** Identifies the source Event and validates the name of its Draft copy. */
export const duplicateEventArgs = z.object({ eventId: zid("events"), name: eventNameSchema });

/** Validates individual Event edit fields, with dates encoded as UTC-midnight milliseconds; the mutation checks cross-field rules. */
export const updateEventArgs = z.object({
  eventId: zid("events"),
  name: eventNameSchema.optional(),
  slug: eventSlugSchema.optional(),
  location: eventLocationSchema.nullable().optional(),
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  startDate: eventDaySchema("startDate").nullable().optional(),
  endDate: eventDaySchema("endDate").nullable().optional(),
  startTime: eventTimeOfDaySchema.nullable().optional(),
  endTime: eventTimeOfDaySchema.nullable().optional(),
  contactEmail: eventContactEmailSchema.nullable().optional(),
  ticketPriceCents: ticketPriceCentsSchema.optional(),
  allowMultipleRegistrationsPerEmail: z.boolean().optional(),
  allowlistOnly: z.boolean().optional(),
  capacity: eventCapacitySchema.optional(),
  waitlistConfirmationText: waitlistConfirmationTextSchema.nullable().optional(),
});

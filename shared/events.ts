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

export const eventNameSchema = z.string().trim().min(1, "Name is required");

export const eventSlugSchema = z.string().trim().min(1, "URL slug is required");

export const eventContactEmailSchema = z
  .string()
  .trim()
  .refine((email) => email === "" || isValidEmail(email), "Enter a valid contact email");

export const eventLocationSchema = z
  .string()
  .trim()
  .max(
    EVENT_LOCATION_MAX_CHARS,
    `Location must be ${EVENT_LOCATION_MAX_CHARS} characters or fewer`,
  );

export const waitlistConfirmationTextSchema = z
  .string()
  .max(
    WAITLIST_CONFIRMATION_TEXT_MAX_CHARS,
    `Confirmation text must be ${WAITLIST_CONFIRMATION_TEXT_MAX_CHARS} characters or fewer`,
  );

export const DEFAULT_WAITLIST_CONFIRMATION_TEXT =
  "You're on the waitlist. We'll email you when registration opens.";

export const DEFAULT_FULL_WAITLIST_CONFIRMATION_TEXT =
  "You're on the waitlist. We'll email you if a spot opens.";

export const PAID_TICKET_PRICE_MESSAGE = `Paid tickets must be at least ${formatPrice(MIN_CHARGE_CENTS)}`;

export const paidTicketPriceCentsSchema = z
  .int("Enter the ticket price in whole cents")
  .min(MIN_CHARGE_CENTS, PAID_TICKET_PRICE_MESSAGE);

export const ticketPriceCentsSchema = z
  .int("Enter the ticket price in whole cents")
  .min(0, "Ticket price cannot be negative")
  .refine((cents) => cents === 0 || cents >= MIN_CHARGE_CENTS, PAID_TICKET_PRICE_MESSAGE)
  .meta({ anyOf: [{ const: 0 }, { minimum: MIN_CHARGE_CENTS }] });

const CAPACITY_LIMIT_MESSAGE = `Enter a whole number from 1 to ${MAX_EVENT_CAPACITY}`;

export const capacityLimitSchema = z
  .int(CAPACITY_LIMIT_MESSAGE)
  .min(1, CAPACITY_LIMIT_MESSAGE)
  .max(MAX_EVENT_CAPACITY, CAPACITY_LIMIT_MESSAGE);

const EVENT_CAPACITY_MESSAGE = `Capacity must be 0 (unlimited) or a whole number from 1 to ${MAX_EVENT_CAPACITY}`;

export const eventCapacitySchema = z
  .number()
  .min(0, { message: EVENT_CAPACITY_MESSAGE, abort: true })
  .max(MAX_EVENT_CAPACITY, { message: EVENT_CAPACITY_MESSAGE, abort: true })
  .int(EVENT_CAPACITY_MESSAGE);

function eventDaySchema(field: "startDate" | "endDate") {
  return z.int().multipleOf(EVENT_DAY_MS, `${field} must be a calendar day at UTC midnight`);
}

export const createEventArgs = z.object({ name: eventNameSchema });

export const duplicateEventArgs = z.object({ eventId: zid("events"), name: eventNameSchema });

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

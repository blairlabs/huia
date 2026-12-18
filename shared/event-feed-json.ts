import { z } from "zod";
import { CURRENCY_CODE } from "@/shared/money";

/** Enumerates the public registration states accepted by the JSON Event feed, excluding Draft. */
export const EVENT_FEED_AVAILABILITIES = ["available", "full", "waitlist", "closed"] as const;

/** Public registration state for choosing a registration or Waitlist action, distinguishing Open Events that are Full. */
export type EventFeedAvailability = (typeof EVENT_FEED_AVAILABILITIES)[number];

const eventFeedJsonEventSchema = z
  .object({
    id: z.string().meta({ description: "Stable across slug edits." }),
    slug: z.string(),
    url: z.url().meta({ description: "The Event's Public page." }),
    name: z.string(),
    location: z.string().nullable(),
    imageUrl: z.url().nullable(),
    excerpt: z.string().meta({ description: "Plain text from the start of the description." }),
    timeZone: z.string().meta({ description: "IANA time zone of the dates and times." }),
    startDate: z.iso.date().nullable().meta({ description: "Null until a date is set." }),
    endDate: z.iso.date().nullable(),
    startTime: z.iso
      .time({ precision: -1 })
      .nullable()
      .meta({ description: "Local HH:MM. Null for an all-day Event." }),
    endTime: z.iso.time({ precision: -1 }).nullable(),
    formattedDates: z.string().meta({ description: "The dates as Huia shows them." }),
    price: z.object({
      cents: z.int().nonnegative(),
      currency: z.literal(CURRENCY_CODE),
      formatted: z.string().meta({ description: '"Free" when cents is 0.' }),
    }),
    availability: z.enum(EVENT_FEED_AVAILABILITIES),
    spotsRemaining: z
      .int()
      .nonnegative()
      .nullable()
      .meta({ description: "Null when the Event has no capacity limit." }),
  })
  .meta({ title: "Event" });

/** Validates the `/events.json` payload and defines the schema published at `/events.schema.json`. */
export const eventFeedJsonSchema = z
  .object({
    events: z
      .array(eventFeedJsonEventSchema)
      .meta({ description: "Upcoming public Events, soonest first." }),
  })
  .meta({ title: "Huia Event feed" });

/** JSON feed payload listing upcoming public Events by last day, with undated Events last. */
export type EventFeedJson = z.infer<typeof eventFeedJsonSchema>;

/** One public Event with an ID stable across slug edits and date and time fields local to the Organisation. */
export type EventFeedJsonEvent = EventFeedJson["events"][number];

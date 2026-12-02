import { z } from "zod";
import { CURRENCY_CODE } from "@/shared/money";

export const EVENT_FEED_AVAILABILITIES = ["available", "full", "waitlist", "closed"] as const;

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

export const eventFeedJsonSchema = z
  .object({
    events: z
      .array(eventFeedJsonEventSchema)
      .meta({ description: "Upcoming public Events, soonest first." }),
  })
  .meta({ title: "Huia Event feed" });

export type EventFeedJson = z.infer<typeof eventFeedJsonSchema>;

export type EventFeedJsonEvent = EventFeedJson["events"][number];

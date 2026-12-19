import type { EventFeed } from "@/features/organization/event-feed";
import { publicEventAvailability } from "@/features/public-event/public-event";
import type { PublicEventAvailability } from "@/features/public-event/public-event";
import { formatEventDates } from "@/lib/format";
import { eventScheduleIsoStrings } from "@/shared/event-schedule";
import { absoluteAppUrl } from "@/lib/seo";
import type {
  EventFeedAvailability,
  EventFeedJson,
  EventFeedJsonEvent,
} from "@/shared/event-feed-json";
import { CURRENCY_CODE, formatTicketPrice } from "@/shared/money";

type EventFeedJsonItem = Pick<
  EventFeed["events"][number],
  | "_id"
  | "slug"
  | "name"
  | "status"
  | "startDate"
  | "endDate"
  | "startTime"
  | "endTime"
  | "location"
  | "ticketPriceCents"
  | "spotsRemaining"
  | "imageUrl"
  | "excerpt"
>;

/** Minimal Organisation and Event fields needed to build the JSON Event feed. */
export type EventFeedJsonInput = {
  readonly org: Pick<EventFeed["org"], "timeZone">;
  readonly events: readonly EventFeedJsonItem[];
};

const FEED_AVAILABILITY: Record<PublicEventAvailability["kind"], EventFeedAvailability | null> = {
  preview: null,
  "waitlist-open": "waitlist",
  "open-available": "available",
  "open-full": "full",
  closed: "closed",
};

function eventFeedJsonEvent(
  appUrl: string,
  event: EventFeedJsonItem,
  timeZone: string,
): EventFeedJsonEvent | null {
  const availability =
    FEED_AVAILABILITY[
      publicEventAvailability({
        mode: "public",
        status: event.status,
        spotsRemaining: event.spotsRemaining,
        ownSeatHoldsCounted: true,
      }).kind
    ];

  if (!availability) return null;

  return {
    id: event._id,
    slug: event.slug,
    url: absoluteAppUrl(appUrl, `/events/${event.slug}`),
    name: event.name,
    location: event.location ?? null,
    imageUrl: event.imageUrl,
    excerpt: event.excerpt,
    timeZone,
    ...eventScheduleIsoStrings(event),
    formattedDates: formatEventDates(event, timeZone),
    price: {
      cents: event.ticketPriceCents,
      currency: CURRENCY_CODE,
      formatted: formatTicketPrice(event.ticketPriceCents),
    },
    availability,
    spotsRemaining: event.spotsRemaining,
  };
}

/** Builds the public JSON feed from the given snapshot, omitting Draft Events and resolving each Event's availability for website buttons. */
export function eventFeedJson(appUrl: string, feed: EventFeedJsonInput): EventFeedJson {
  return {
    events: feed.events.flatMap((event) => {
      const item = eventFeedJsonEvent(appUrl, event, feed.org.timeZone);

      return item ? [item] : [];
    }),
  };
}

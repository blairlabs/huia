import { absoluteAppUrl, publicPageHead } from "@/lib/seo";
import type { JsonLd, PageHead } from "@/lib/seo";
import { publicEventAvailability } from "@/features/public-event/public-event";
import type { PublicEventAvailability } from "@/features/public-event/public-event";
import type { PublicEvent } from "@/features/public-event/use-public-event";
import { MINUTE_MS } from "@/shared/event-schedule";
import { PUBLIC_EVENT_EXCERPT_MAX_CHARS } from "@/shared/limits";
import { CURRENCY_CODE, centsToPrice } from "@/shared/money";
import { richTextExcerpt } from "@/shared/rich-text-plain-text";
import { zonedWallClockToInstant } from "@/shared/time-zone";

const OFFER_AVAILABILITY: Record<PublicEventAvailability["kind"], string | null> = {
  preview: null,
  "waitlist-open": "https://schema.org/PreOrder",
  "open-available": "https://schema.org/InStock",
  "open-full": "https://schema.org/SoldOut",
  closed: "https://schema.org/SoldOut",
};

/**
 * The Event and Organisation fields needed to build a Public Event page's metadata and structured
 * data.
 */
export type PublicEventSeoInput = {
  readonly event: Pick<
    PublicEvent["event"],
    | "slug"
    | "name"
    | "status"
    | "description"
    | "spotsRemaining"
    | "imageUrl"
    | "ticketPriceCents"
    | "startDate"
    | "endDate"
    | "startTime"
    | "endTime"
    | "location"
    | "latitude"
    | "longitude"
  >;
  readonly org: Pick<PublicEvent["org"], "name" | "timeZone">;
};

function pad(value: number): string {
  return String(Math.abs(value)).padStart(2, "0");
}

function isoDate(day: number): string {
  return new Date(day).toISOString().slice(0, 10);
}

function isoDateTime(day: number, minutes: number, timeZone: string): string {
  const wallClock = day + minutes * MINUTE_MS;
  const offsetMinutes = (wallClock - zonedWallClockToInstant(wallClock, timeZone)) / MINUTE_MS;
  const sign = offsetMinutes < 0 ? "-" : "+";
  const offset = `${sign}${pad(Math.trunc(offsetMinutes / 60))}:${pad(offsetMinutes % 60)}`;

  return `${new Date(wallClock).toISOString().slice(0, 16)}:00${offset}`;
}

function eventDates(event: PublicEventSeoInput["event"], timeZone: string) {
  const { startDate, endDate, startTime, endTime } = event;

  if (startDate === undefined) return null;

  const lastDay = endDate ?? startDate;

  if (startTime === undefined) {
    return { startDate: isoDate(startDate), endDate: isoDate(lastDay) };
  }

  if (endTime !== undefined) {
    return {
      startDate: isoDateTime(startDate, startTime, timeZone),
      endDate: isoDateTime(lastDay, endTime, timeZone),
    };
  }

  return {
    startDate: isoDateTime(startDate, startTime, timeZone),
    endDate: lastDay === startDate ? undefined : isoDate(lastDay),
  };
}

function eventPlace(event: PublicEventSeoInput["event"]): JsonLd | undefined {
  if (!event.location) return undefined;

  const geo =
    event.latitude === undefined || event.longitude === undefined
      ? undefined
      : { "@type": "GeoCoordinates", latitude: event.latitude, longitude: event.longitude };

  return { "@type": "Place", name: event.location, address: event.location, geo };
}

/**
 * Builds schema.org Event JSON-LD for a Public Event, timing dates in the Organisation's time zone,
 * omitting the offer for a Draft Event, and returning null until the Event has a start date.
 */
export function eventJsonLd(
  appUrl: string,
  { event, org }: PublicEventSeoInput,
  description: string,
): JsonLd | null {
  const dates = eventDates(event, org.timeZone);

  if (!dates) return null;

  const url = absoluteAppUrl(appUrl, `/events/${event.slug}`);
  const place = eventPlace(event);

  const availability =
    OFFER_AVAILABILITY[
      publicEventAvailability({
        mode: "public",
        status: event.status,
        spotsRemaining: event.spotsRemaining,
        ownSeatHoldsCounted: true,
      }).kind
    ];

  return {
    "@type": "Event",
    name: event.name,
    ...dates,
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: place ? "https://schema.org/OfflineEventAttendanceMode" : undefined,
    location: place,
    image: event.imageUrl ? [event.imageUrl] : undefined,
    description: description || undefined,
    url,
    organizer: { "@type": "Organization", name: org.name, url: absoluteAppUrl(appUrl, "/") },
    offers: availability
      ? {
          "@type": "Offer",
          price: centsToPrice(event.ticketPriceCents),
          priceCurrency: CURRENCY_CODE,
          availability,
          url,
        }
      : undefined,
  };
}

/**
 * Builds the Public Event page head from a rich-text excerpt, canonicalising to `/events/$event`
 * whatever the title.
 */
export function publicEventHead(
  appUrl: string,
  data: PublicEventSeoInput,
  title: string,
): PageHead {
  const description = richTextExcerpt(data.event.description, PUBLIC_EVENT_EXCERPT_MAX_CHARS);

  return publicPageHead(appUrl, {
    title,
    siteName: data.org.name,
    description,
    path: `/events/${data.event.slug}`,
    imageUrl: data.event.imageUrl,
    jsonLd: eventJsonLd(appUrl, data, description),
  });
}

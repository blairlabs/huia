import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { formatEventDates } from "@/lib/format";
import { absoluteAppUrl, EVENT_FEED_PATH } from "@/lib/seo";
import { formatTicketPrice } from "@/shared/money";

/** Public Event feed snapshot returned by the Event feed query, containing the Organisation summary and upcoming Events. */
export type EventFeed = NonNullable<FunctionReturnType<typeof api.organizations.getEventFeed>>;

type EventFeedItem = Pick<
  EventFeed["events"][number],
  | "_id"
  | "slug"
  | "name"
  | "startDate"
  | "endDate"
  | "startTime"
  | "endTime"
  | "location"
  | "ticketPriceCents"
  | "imageUrl"
  | "excerpt"
  | "publishedAt"
>;

/** Event feed snapshot accepted by the RSS renderer, with Event items narrowed to the fields the feed needs. */
export type EventFeedInput = Omit<EventFeed, "events"> & { events: readonly EventFeedItem[] };

// eslint-disable-next-line no-control-regex -- XML 1.0 forbids these characters, and one in an Event name would break the whole feed.
const XML_INVALID_CHARACTERS = /[\u0000-\u0008\v\f\u000E-\u001F\uFFFE\uFFFF]/gu;

function escapeXml(value: string): string {
  return value
    .replaceAll(XML_INVALID_CHARACTERS, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function element(name: string, value: string): string {
  return `<${name}>${escapeXml(value)}</${name}>`;
}

function eventFeedItemDescription(event: EventFeedItem, timeZone: string): string {
  const paragraphs = [
    formatEventDates(event, timeZone),
    event.location,
    formatTicketPrice(event.ticketPriceCents),
    event.excerpt,
  ].filter((paragraph): paragraph is string => Boolean(paragraph));

  return paragraphs.map((paragraph) => `<p>${escapeXml(paragraph)}</p>`).join("");
}

function eventFeedItemXml(appUrl: string, event: EventFeedItem, timeZone: string): string {
  const url = absoluteAppUrl(appUrl, `/events/${event.slug}`);

  return [
    "<item>",
    element("title", event.name),
    element("link", url),
    `<guid isPermaLink="false">${escapeXml(absoluteAppUrl(appUrl, `/#event-${event._id}`))}</guid>`,
    element("pubDate", new Date(event.publishedAt).toUTCString()),
    element("description", eventFeedItemDescription(event, timeZone)),
    event.imageUrl ? `<media:content url="${escapeXml(event.imageUrl)}" medium="image"/>` : "",
    "</item>",
  ].join("");
}

/** Renders the feed snapshot as RSS 2.0 XML with Events ordered newest-published first, invalid XML characters stripped, and builtAt as the last build date. */
export function eventFeedXml(appUrl: string, feed: EventFeedInput, builtAt: number): string {
  const homeUrl = absoluteAppUrl(appUrl, "/");
  const title = `${feed.org.name} events`;

  const channel = [
    element("title", title),
    element("link", homeUrl),
    element("description", feed.org.description || title),
    element("lastBuildDate", new Date(builtAt).toUTCString()),
    `<atom:link href="${escapeXml(absoluteAppUrl(appUrl, EVENT_FEED_PATH))}" rel="self" type="application/rss+xml"/>`,
    feed.org.imageUrl
      ? `<image>${element("url", feed.org.imageUrl)}${element("title", title)}${element("link", homeUrl)}</image>`
      : "",
    ...feed.events
      .toSorted((a, b) => b.publishedAt - a.publishedAt)
      .map((event) => eventFeedItemXml(appUrl, event, feed.org.timeZone)),
  ];

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">',
    `<channel>${channel.join("")}</channel>`,
    "</rss>",
    "",
  ].join("\n");
}

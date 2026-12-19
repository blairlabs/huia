import { eventCalendarSpan, icsDate, icsUtcStamp } from "@/shared/event-ics";
import type { EventCalendarDetails } from "@/shared/event-ics";

function calendarQuery(params: Record<string, string | undefined>): string {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }

  return query.toString().replaceAll("+", "%20");
}

/** Builds a Google Calendar compose link in the supplied time zone, using the start if the span has no end. */
export function googleCalendarUrl(details: EventCalendarDetails): string {
  const span = eventCalendarSpan(details);

  const dates = span.allDay
    ? `${icsDate(span.startDay)}/${icsDate(span.endDayExclusive)}`
    : `${icsUtcStamp(span.start)}/${icsUtcStamp(span.end ?? span.start)}`;

  return `https://calendar.google.com/calendar/render?${calendarQuery({
    action: "TEMPLATE",
    text: details.title,
    dates,
    ctz: details.timeZone,
    location: details.location,
    details: details.description,
  })}`;
}

function isoDay(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

function isoInstant(ts: number): string {
  return new Date(ts).toISOString().replace(".000Z", "Z");
}

/** Builds an Outlook.com compose link with UTC instants or all-day date boundaries; a missing end repeats the start. */
export function outlookCalendarUrl(details: EventCalendarDetails): string {
  const span = eventCalendarSpan(details);

  const when = span.allDay
    ? { startdt: isoDay(span.startDay), enddt: isoDay(span.endDayExclusive), allday: "true" }
    : { startdt: isoInstant(span.start), enddt: isoInstant(span.end ?? span.start) };

  return `https://outlook.live.com/calendar/0/deeplink/compose?${calendarQuery({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: details.title,
    ...when,
    location: details.location,
    body: details.description,
  })}`;
}

/** Provider-specific web compose URLs, not calendar file downloads. */
export type EventCalendarLinks = { google: string; outlook: string };

/** Prefills both providers' compose links from the same dated Event and optional description and location. */
export function eventCalendarLinks(details: EventCalendarDetails): EventCalendarLinks {
  return { google: googleCalendarUrl(details), outlook: outlookCalendarUrl(details) };
}

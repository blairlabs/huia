import { describe, expect, it } from "vite-plus/test";
import { asId } from "@/lib/ids";
import { eventFeedJson } from "@/features/organization/event-feed-json";
import type { EventFeedJsonInput } from "@/features/organization/event-feed-json";
import { eventFeedJsonSchema } from "@/shared/event-feed-json";

type FeedEvent = EventFeedJsonInput["events"][number];

const APP_URL = "https://huia.example/";

function feedEvent(overrides: Partial<FeedEvent> = {}): FeedEvent {
  return {
    _id: asId<"events">("event1"),
    slug: "quiz-night",
    name: "Quiz Night",
    status: "open",
    startDate: Date.UTC(2026, 11, 12),
    endDate: undefined,
    startTime: 19 * 60 + 5,
    endTime: undefined,
    location: "Town Hall",
    ticketPriceCents: 2500,
    spotsRemaining: 12,
    imageUrl: "https://cdn.example/banner.jpg",
    excerpt: "Bring a team.",
    ...overrides,
  };
}

function feedJson(events: FeedEvent[]) {
  return eventFeedJson(APP_URL, { org: { timeZone: "Pacific/Auckland" }, events });
}

describe("eventFeedJson", () => {
  it("gives a website each Event's fields separately instead of folded into a description", () => {
    expect(feedJson([feedEvent()]).events).toEqual([
      {
        id: "event1",
        slug: "quiz-night",
        url: "https://huia.example/events/quiz-night",
        name: "Quiz Night",
        location: "Town Hall",
        imageUrl: "https://cdn.example/banner.jpg",
        excerpt: "Bring a team.",
        timeZone: "Pacific/Auckland",
        startDate: "2026-12-12",
        endDate: null,
        startTime: "19:05",
        endTime: null,
        formattedDates: expect.stringContaining("7:05"),
        price: { cents: 2500, currency: "NZD", formatted: "$25.00" },
        availability: "available",
        spotsRemaining: 12,
      },
    ]);
  });

  it("matches the published schema, including an undated, free, unlimited Event", () => {
    const json = feedJson([
      feedEvent(),
      feedEvent({
        startDate: undefined,
        startTime: undefined,
        location: undefined,
        imageUrl: null,
        ticketPriceCents: 0,
        spotsRemaining: null,
      }),
    ]);

    expect(eventFeedJsonSchema.parse(json)).toEqual(json);
    expect(json.events[1]).toMatchObject({
      startDate: null,
      startTime: null,
      location: null,
      formattedDates: "Date to be announced",
      price: { cents: 0, formatted: "Free" },
      spotsRemaining: null,
    });
  });

  it("tells a website which registration button to show", () => {
    const availability = feedJson([
      feedEvent({ status: "open", spotsRemaining: 3 }),
      feedEvent({ status: "open", spotsRemaining: 0 }),
      feedEvent({ status: "waitlist" }),
      feedEvent({ status: "closed" }),
    ]).events.map((event) => event.availability);

    expect(availability).toEqual(["available", "full", "waitlist", "closed"]);
  });

  it("never publishes a Draft Event", () => {
    expect(feedJson([feedEvent({ status: "draft" })]).events).toEqual([]);
  });

  it("keeps the query's soonest-first order", () => {
    const slugs = feedJson([
      feedEvent({ slug: "soonest" }),
      feedEvent({ slug: "later" }),
    ]).events.map((event) => event.slug);

    expect(slugs).toEqual(["soonest", "later"]);
  });
});

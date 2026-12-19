import { describe, expect, it } from "vite-plus/test";
import { eventJsonLd, publicEventHead } from "@/features/public-event/public-event-seo";
import type { PublicEventSeoInput } from "@/features/public-event/public-event-seo";

const APP_URL = "https://huia.example";

const QUIZ_DAY = Date.UTC(2026, 11, 5);

function publicEvent(event: Partial<PublicEventSeoInput["event"]> = {}): PublicEventSeoInput {
  return {
    event: {
      slug: "quiz-night",
      name: "Quiz Night",
      status: "open",
      ticketPriceCents: 1500,
      spotsRemaining: null,
      imageUrl: "https://cdn.example/banner.jpg",
      startDate: QUIZ_DAY,
      startTime: 19 * 60,
      endTime: 21 * 60 + 30,
      location: "Town Hall",
      latitude: -36.85,
      longitude: 174.76,
      description: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Trivia </script>" }] }],
      },
      ...event,
    },
    org: { name: "Club", timeZone: "Pacific/Auckland" },
  };
}

describe("eventJsonLd", () => {
  it("describes a timed Event with its offset, place and offer", () => {
    expect(eventJsonLd(APP_URL, publicEvent(), "Trivia")).toMatchInlineSnapshot(`
      {
        "@type": "Event",
        "description": "Trivia",
        "endDate": "2026-12-05T21:30:00+13:00",
        "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode",
        "eventStatus": "https://schema.org/EventScheduled",
        "image": [
          "https://cdn.example/banner.jpg",
        ],
        "location": {
          "@type": "Place",
          "address": "Town Hall",
          "geo": {
            "@type": "GeoCoordinates",
            "latitude": -36.85,
            "longitude": 174.76,
          },
          "name": "Town Hall",
        },
        "name": "Quiz Night",
        "offers": {
          "@type": "Offer",
          "availability": "https://schema.org/InStock",
          "price": 15,
          "priceCurrency": "NZD",
          "url": "https://huia.example/events/quiz-night",
        },
        "organizer": {
          "@type": "Organization",
          "name": "Club",
          "url": "https://huia.example/",
        },
        "startDate": "2026-12-05T19:00:00+13:00",
        "url": "https://huia.example/events/quiz-night",
      }
    `);
  });

  it("uses calendar dates for an all-day Event", () => {
    const jsonLd = eventJsonLd(
      APP_URL,
      publicEvent({ startTime: undefined, endTime: undefined, endDate: Date.UTC(2026, 11, 7) }),
      "",
    );

    expect(jsonLd).toMatchObject({ startDate: "2026-12-05", endDate: "2026-12-07" });
  });

  it("ends a multi-day timed Event without an end time on its last day", () => {
    const jsonLd = eventJsonLd(
      APP_URL,
      publicEvent({ endTime: undefined, endDate: Date.UTC(2026, 11, 7) }),
      "",
    );

    expect(jsonLd).toMatchObject({ startDate: "2026-12-05T19:00:00+13:00", endDate: "2026-12-07" });
  });

  it.each([
    ["waitlist", null, "https://schema.org/PreOrder"],
    ["open", 0, "https://schema.org/SoldOut"],
    ["closed", null, "https://schema.org/SoldOut"],
  ] as const)("maps a %s Event with %s spots to %s", (status, spotsRemaining, availability) => {
    expect(eventJsonLd(APP_URL, publicEvent({ status, spotsRemaining }), "")).toMatchObject({
      offers: { availability },
    });
  });

  it("prices a free Event at zero", () => {
    expect(eventJsonLd(APP_URL, publicEvent({ ticketPriceCents: 0 }), "")).toMatchObject({
      offers: { price: 0 },
    });
  });

  it("is omitted until the Event has a start date", () => {
    expect(
      eventJsonLd(APP_URL, publicEvent({ startDate: undefined, startTime: undefined }), ""),
    ).toBeNull();
  });
});

describe("publicEventHead", () => {
  it("canonicalises to the Event page whatever the title", () => {
    const head = publicEventHead(APP_URL, publicEvent(), "Register · Quiz Night · Club");

    expect(head.links).toContainEqual({
      rel: "canonical",
      href: "https://huia.example/events/quiz-night",
    });
    expect(head.meta).toContainEqual({ name: "description", content: "Trivia </script>" });
  });
});

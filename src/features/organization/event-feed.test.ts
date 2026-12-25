import { describe, expect, it } from "vite-plus/test";
import { asId } from "@/shared/ids";
import { eventFeedXml } from "@/features/organization/event-feed";
import type { EventFeedInput } from "@/features/organization/event-feed";

type FeedEvent = EventFeedInput["events"][number];

const APP_URL = "https://huia.example/";
const BUILT_AT = Date.UTC(2026, 11, 1, 10);

function feedEvent(overrides: Partial<FeedEvent> = {}): FeedEvent {
  return {
    _id: asId<"events">("event1"),
    slug: "quiz-night",
    name: "Quiz Night",
    startDate: Date.UTC(2026, 11, 12),
    endDate: undefined,
    startTime: 19 * 60,
    endTime: undefined,
    location: "Town Hall",
    ticketPriceCents: 0,
    imageUrl: null,
    excerpt: "",
    publishedAt: Date.UTC(2026, 11, 1, 9),
    ...overrides,
  };
}

function feed(events: FeedEvent[], imageUrl: string | null = null): EventFeedInput {
  return {
    org: { name: "Club", timeZone: "Pacific/Auckland", description: "", imageUrl },
    events,
  };
}

describe("eventFeedXml", () => {
  it("links each Event's Public page and dates it by when it was published", () => {
    const xml = eventFeedXml(APP_URL, feed([feedEvent()]), BUILT_AT);

    expect(xml).toContain("<title>Club events</title>");
    expect(xml).toContain("<lastBuildDate>Tue, 01 Dec 2026 10:00:00 GMT</lastBuildDate>");
    expect(xml).toContain("<link>https://huia.example/events/quiz-night</link>");
    expect(xml).toContain('<guid isPermaLink="false">https://huia.example/#event-event1</guid>');
    expect(xml).toContain("<pubDate>Tue, 01 Dec 2026 09:00:00 GMT</pubDate>");
    expect(xml).toContain(
      '<atom:link href="https://huia.example/events.rss" rel="self" type="application/rss+xml"/>',
    );
    expect(xml).toContain("&lt;p&gt;Town Hall&lt;/p&gt;&lt;p&gt;Free&lt;/p&gt;");
  });

  it("escapes Event text twice inside the HTML description, once elsewhere", () => {
    const xml = eventFeedXml(
      APP_URL,
      feed([feedEvent({ name: "Fish & <Chips>", location: "Tom's <Bar>" })]),
      BUILT_AT,
    );

    expect(xml).toContain("<title>Fish &amp; &lt;Chips&gt;</title>");
    expect(xml).toContain("&lt;p&gt;Tom&amp;apos;s &amp;lt;Bar&amp;gt;&lt;/p&gt;");
    expect(xml).not.toContain("<Chips>");
  });

  it("drops characters XML cannot carry", () => {
    expect(
      eventFeedXml(APP_URL, feed([feedEvent({ name: "Quiz\u0007 Night" })]), BUILT_AT),
    ).toContain("<title>Quiz Night</title>");
  });

  it("adds the banner and the Organisation image only when they exist", () => {
    const bare = eventFeedXml(APP_URL, feed([feedEvent()]), BUILT_AT);

    expect(bare).not.toContain("<media:content");
    expect(bare).not.toContain("<image>");

    const withImages = eventFeedXml(
      APP_URL,
      feed(
        [feedEvent({ imageUrl: "https://cdn.example/banner.jpg?a=1&b=2" })],
        "https://cdn.example/logo.png",
      ),
      BUILT_AT,
    );

    expect(withImages).toContain(
      '<media:content url="https://cdn.example/banner.jpg?a=1&amp;b=2" medium="image"/>',
    );
    expect(withImages).toContain("<image><url>https://cdn.example/logo.png</url>");
  });

  it("lists the most recently published Event first", () => {
    const xml = eventFeedXml(
      APP_URL,
      feed([
        feedEvent({ slug: "soonest", publishedAt: Date.UTC(2026, 10, 1) }),
        feedEvent({ slug: "newest", publishedAt: Date.UTC(2026, 11, 1) }),
      ]),
      BUILT_AT,
    );

    expect(xml.indexOf("/events/newest")).toBeLessThan(xml.indexOf("/events/soonest"));
  });

  it("keeps an Event's guid when its slug changes, so readers don't announce it again", () => {
    const renamed = eventFeedXml(APP_URL, feed([feedEvent({ slug: "summer-quiz" })]), BUILT_AT);

    expect(renamed).toContain("<link>https://huia.example/events/summer-quiz</link>");
    expect(renamed).toContain(
      '<guid isPermaLink="false">https://huia.example/#event-event1</guid>',
    );
  });
});

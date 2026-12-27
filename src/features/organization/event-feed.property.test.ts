// @vitest-environment happy-dom
import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { expect } from "vite-plus/test";
import { eventFeedXml } from "@/features/organization/event-feed";
import { asId } from "@/shared/ids";
import { endTask, propertyOptions, storedName, typedText } from "@/shared/typed-text-test-helper";

function withPlainLineBreaks(text: string | null | undefined) {
  return text?.replaceAll(/\r\n?/gu, "\n");
}

it.effect.prop(
  "the event feed shows typed text as it was typed and gains no elements from it",
  { orgName: storedName(typedText), name: storedName(typedText), location: storedName(typedText) },
  ({ orgName, name, location }) =>
    Effect.promise(async () => {
      await endTask();

      const xml = eventFeedXml(
        "https://huia.example/",
        {
          org: { name: orgName, timeZone: "Pacific/Auckland", description: "", imageUrl: null },
          events: [
            {
              _id: asId<"events">("event1"),
              slug: "quiz-night",
              name,
              startDate: Date.UTC(2026, 11, 12),
              location,
              ticketPriceCents: 0,
              imageUrl: null,
              excerpt: "",
              publishedAt: 0,
            },
          ],
        },
        0,
      );

      const parser = new DOMParser();
      const channel = parser.parseFromString(xml, "text/xml").querySelector("channel");
      const [orgTitle, title] = channel?.querySelectorAll("title") ?? [];
      const description = channel?.querySelector("item > description")?.textContent ?? "";
      const paragraphs = parser.parseFromString(description, "text/html").body.children;

      expect(channel?.querySelectorAll("*")).toHaveLength(11);
      expect(withPlainLineBreaks(orgTitle?.textContent)).toBe(
        withPlainLineBreaks(`${orgName} events`),
      );
      expect(withPlainLineBreaks(title?.textContent)).toBe(withPlainLineBreaks(name));
      expect(Array.from(paragraphs, ({ tagName }) => tagName)).toEqual(["P", "P", "P"]);
      expect(withPlainLineBreaks(paragraphs[1]?.textContent)).toBe(withPlainLineBreaks(location));
    }),
  propertyOptions(100),
);

import { it } from "@effect/vitest";
import { expect } from "vite-plus/test";
import { buildEventIcs } from "@/shared/event-ics";
import { propertyOptions, storedName, typedText } from "@/shared/typed-text-test-helper";

const LINE_BREAK = /\r\n|\r|\n/;

function readIcsText(value: string | undefined) {
  return value?.replaceAll(/\\([\\;,n])/gu, (_, escaped: string) =>
    escaped === "n" ? "\n" : escaped,
  );
}

it.prop(
  "a calendar file shows the typed event name and place and gains no lines from them",
  { title: storedName(typedText), location: storedName(typedText) },
  ({ title, location }) => {
    const lines = buildEventIcs({
      title,
      location,
      uid: "event-1@huia.app",
      stampedAt: 0,
      timeZone: "Pacific/Auckland",
      schedule: { startDate: 0, endDate: undefined, startTime: undefined, endTime: undefined },
    }).split(LINE_BREAK);

    const valueOf = (property: string) =>
      readIcsText(lines.find((line) => line.startsWith(property))?.slice(property.length));

    expect(lines).toHaveLength(15);
    expect(valueOf("SUMMARY:")).toBe(title.replaceAll(/\r\n?/gu, "\n"));
    expect(valueOf("LOCATION:")).toBe(location.replaceAll(/\r\n?/gu, "\n"));
  },
  propertyOptions(200),
);

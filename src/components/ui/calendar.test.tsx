import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { Calendar } from "@/components/ui/calendar";

/** February 2026 starts on a Sunday and fills exactly four weeks. */
const FOUR_WEEK_MONTH = new Date(2026, 1, 1);

function countMatches(markup: string, pattern: RegExp): number {
  return markup.match(pattern)?.length ?? 0;
}

test("a four-week month still renders six weeks, so the calendar keeps its height", () => {
  const markup = renderToStaticMarkup(<Calendar defaultMonth={FOUR_WEEK_MONTH} />);

  expect(countMatches(markup, /role="gridcell"/gu)).toBe(42);
});

test("a caller can turn the fixed height off", () => {
  const markup = renderToStaticMarkup(
    <Calendar defaultMonth={FOUR_WEEK_MONTH} fixedWeeks={false} />,
  );

  expect(countMatches(markup, /role="gridcell"/gu)).toBe(28);
});

test("a caller's classes join the calendar's own on a styled part", () => {
  const markup = renderToStaticMarkup(
    <Calendar classNames={{ weekday: "caller-weekday" }} defaultMonth={FOUR_WEEK_MONTH} />,
  );

  expect(markup).toContain("text-muted-foreground/72 caller-weekday");
});

test("a caller's classes reach a part the calendar leaves unstyled", () => {
  const markup = renderToStaticMarkup(
    <Calendar classNames={{ weekdays: "caller-weekdays" }} defaultMonth={FOUR_WEEK_MONTH} />,
  );

  expect(markup).toContain("caller-weekdays");
});

test("a caller's formatter keeps the short month names in the dropdown", () => {
  const markup = renderToStaticMarkup(
    <Calendar
      captionLayout="dropdown"
      defaultMonth={FOUR_WEEK_MONTH}
      formatters={{ formatWeekdayName: () => "Wd" }}
    />,
  );

  expect(markup).toContain(">Wd<");
  expect(markup).toContain(">Sept<");
});

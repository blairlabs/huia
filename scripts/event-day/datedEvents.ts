import { Clock, Effect } from "effect";
import { inBrowser, openBrowserPage } from "./browser.ts";
import { planGuest } from "./cast.ts";
import { openHelper } from "./doors.ts";
import { note } from "./ledger.ts";
import { scheduleCampaign, signInAsAdmin } from "./organizer.ts";
import { openPassingEvent } from "./passingEvent.ts";
import type { RuleInfo } from "./rules.ts";
import { confirmationSubject, fillInFreeForm } from "./visitor.ts";
import { reportProblem, waitFor } from "./world.ts";
import type { World } from "./world.ts";

/** Where the organisation is. Every time on its events is a time there. */
const HOME = "Pacific/Auckland";

const DAY_MS = 86_400_000;

/** The day and time in New Zealand at `instant`, as `2026-12-31T19:00`. */
const atHome = (instant: number) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: HOME,
    dateStyle: "short",
    timeStyle: "short",
  })
    .format(instant)
    .replace(" ", "T");

/** The moment a clock in New Zealand shows `wallClock`, such as `2026-12-31T19:00`. */
function instantAtHome(wallClock: string): number {
  const nearby = new Date(`${wallClock}:00Z`);

  const offset = new Intl.DateTimeFormat("en", { timeZone: HOME, timeZoneName: "longOffset" })
    .formatToParts(nearby)
    .find(({ type }) => type === "timeZoneName")
    ?.value.replace("GMT", "");

  return Date.parse(`${wallClock}:00${offset ?? ""}`);
}

type DatedEvent = {
  readonly name: string;
  readonly slug: string;
  readonly from: string;
  readonly to: string;
  readonly starts: string | null;
  readonly ends: string | null;
};

/** Three events that are on today: one in the evening until after midnight, one on its middle day, and one for a few hours. */
function planDates(now: number): readonly DatedEvent[] {
  const day = (offset: number) => atHome(now + offset * DAY_MS).slice(0, 10);

  return [
    {
      name: "Night market",
      slug: "night-market",
      from: day(0),
      to: day(1),
      starts: "19:00",
      ends: "01:00",
    },
    {
      name: "Weaving weekend",
      slug: "weaving-weekend",
      from: day(-1),
      to: day(1),
      starts: null,
      ends: null,
    },
    {
      name: "Open studio",
      slug: "open-studio",
      from: day(0),
      to: day(0),
      starts: "09:15",
      ends: "17:30",
    },
  ];
}

const minutesOf = (time: string | null) =>
  time === null ? null : Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

const LONG_DAY = new Intl.DateTimeFormat("en-NZ", { weekday: "long", timeZone: "UTC" });

/** What anyone, anywhere, has to be able to read about when an event is: its days and its times in New Zealand. */
function wordsFor({ from, to, starts, ends }: DatedEvent): RegExp[] {
  const days = [...new Set([from, to])].flatMap((day) => [
    new RegExp(`\\b${LONG_DAY.format(Date.parse(day))}\\b`),
    new RegExp(`\\b${Number(day.slice(8))}\\b`),
  ]);

  const times = [starts, ends].flatMap((time) => {
    if (time === null) return [];

    const hours = Number(time.slice(0, 2));

    return [
      new RegExp(
        `\\b${hours % 12 || 12}:${time.slice(3)}\\s*${hours < 12 ? "am" : "pm"}|\\b${time}\\b`,
        "i",
      ),
    ];
  });

  return [...days, ...times];
}

const WRONG_TIME: RuleInfo = {
  name: "Everyone reads the same day and time for an event, wherever they are",
  severity: "critical",
  experience: "Someone comes on the wrong day, or hours too late.",
};

const checkWords = (world: World, event: DatedEvent, where: string, text: string) => {
  const missing = wordsFor(event).filter((words) => !words.test(text));

  if (missing.length === 0) return;

  world.violations.push({
    rule: WRONG_TIME,
    found: `${event.name} is on ${event.from} ${event.starts ?? ""} to ${event.to} ${event.ends ?? ""}, and ${where} doesn't say ${missing.map(String).join(" or ")}: "${text.slice(0, 300).replaceAll("\n", " / ")}"`,
  });
};

const stamp = (instant: number) => new Date(instant).toISOString().replaceAll(/[-:]|\.\d+/g, "");

/** Checks the start and end in every "add to Google Calendar" link in `html`. */
const checkCalendarLinks = (world: World, event: DatedEvent, html: string) => {
  const links = [...html.matchAll(/calendar\.google\.com\/calendar\/render[^"]*?dates=([^&"]+)/g)];

  const expected =
    event.starts === null || event.ends === null
      ? `${event.from.replaceAll("-", "")}/${new Date(Date.parse(event.to) + DAY_MS).toISOString().slice(0, 10).replaceAll("-", "")}`
      : `${stamp(instantAtHome(`${event.from}T${event.starts}`))}/${stamp(instantAtHome(`${event.to}T${event.ends}`))}`;

  const wrong = links.find(([, dates = ""]) => decodeURIComponent(dates) !== expected);

  if (links.length === 0 || wrong) {
    world.violations.push({
      rule: WRONG_TIME,
      found: `The email for ${event.name} puts ${wrong ? decodeURIComponent(wrong[1] ?? "") : "nothing"} in Google Calendar instead of ${expected}`,
    });
  }
};

const EMAIL_WITHOUT_DATE: RuleInfo = {
  name: "The ticket email says when the event is",
  severity: "minor",
  experience: "Someone looks the email up to see when to come, and has to open their ticket first.",
};

const ON_OVERVIEW: RuleInfo = {
  name: "An event that is on today is on the overview",
  severity: "major",
  experience: "On the day itself, the organiser opens Huia and can't find the event.",
};

const WHOSE_TIME: RuleInfo = {
  name: "Someone who schedules an email from abroad can tell whose time they are choosing",
  severity: "major",
  experience:
    "An organiser in New York types 9:00 for their own morning, and everyone gets the email in the middle of the night.",
};

/** An organiser in New York looks for today's events and schedules an email for `event`, by New Zealand's clock. */
const workFromAbroad = Effect.fnUntraced(function* (
  world: World,
  here: World,
  events: readonly DatedEvent[],
  to: string,
) {
  const page = yield* openBrowserPage(world, "The organiser in New York", world.browser, {
    isInNewYork: true,
  });

  yield* signInAsAdmin(world, page);

  const overview = yield* inBrowser(world, "Read the overview", async () => {
    await page.goto(`${world.services.appUrl}/dashboard`);
    await page.getByText("All events").waitFor();

    return await page.locator("main").innerText();
  });

  const absent = events.filter(({ name }) => !overview.includes(name));

  if (absent.length > 0) {
    world.violations.push({
      rule: ON_OVERVIEW,
      found: `${absent.map(({ name }) => name).join(", ")} is on today and is not on the overview`,
    });
  }

  /** The next whole minute that is more than a minute away, so that the form can be filled in before it. */
  const dueAt = Math.ceil(((yield* Clock.currentTimeMillis) + 75_000) / 60_000) * 60_000;
  const sendAt = atHome(dueAt);
  const subject = "Tonight at the night market";

  const { form, said } = yield* scheduleCampaign(here, page, "tasting", {
    subject,
    text: "See you tonight.",
    sendAt,
  });

  world.ledger.scheduledCampaigns.push({ subject, dueAt, to });

  if (!/Auckland|New Zealand|NZ[DS]?T|GMT|UTC|time ?zone/i.test(`${form} ${said}`)) {
    world.violations.push({
      rule: WHOSE_TIME,
      found: `An organiser in New York was asked when to send an email. Neither the form nor "${said}" names a time zone`,
    });
  }

  const shown = minutesOf(sendAt.slice(11)) ?? 0;
  const clock = `${Math.floor(shown / 60) % 12 || 12}:${sendAt.slice(14)}`;

  if (!said.includes(clock)) {
    yield* reportProblem(world, `An email scheduled for ${sendAt} in New Zealand says "${said}"`);
  }
}, Effect.scoped);

/** Three events with real dates, read by a visitor and an organiser who are both in New York with US English browsers. */
export const visitFromAbroad = Effect.fn("visitFromAbroad")(function* (world: World) {
  const { client: organizer } = yield* openHelper(world, "the organiser", world.dashboard);
  const dates = planDates(yield* Clock.currentTimeMillis);

  const opened = yield* Effect.forEach(
    dates,
    Effect.fnUntraced(function* (dated) {
      const { here } = yield* openPassingEvent(world, organizer, dated, {
        startDate: Date.parse(dated.from),
        endDate: dated.to === dated.from ? null : Date.parse(dated.to),
        startTime: minutesOf(dated.starts),
        endTime: minutesOf(dated.ends),
      });

      return { dated, here };
    }),
  );

  const page = yield* openBrowserPage(world, "Visitor in New York", world.browser, {
    isInNewYork: true,
  });

  const read = (path: string, name: string) =>
    inBrowser(world, "Read a page from New York", async () => {
      await page.goto(`${world.services.appUrl}${path}`);
      await page.getByText(name).filter({ visible: true }).first().waitFor();

      return await page.locator("body").innerText();
    });

  for (const { dated, here } of opened) {
    const person = planGuest(world.seed, "tasting", dated.slug);

    checkWords(world, dated, "its page", yield* read(`/events/${dated.slug}`, dated.name));

    const form = yield* fillInFreeForm(here, person);
    const answer = yield* form.submit(form.page);

    if (answer.kind !== "registered") {
      yield* reportProblem(world, `${person.id} could not register for ${dated.name}`);
      continue;
    }

    checkWords(world, dated, "the ticket", yield* read(`/t/${answer.accessToken}`, dated.name));

    const email = yield* waitFor(`The confirmation email for ${dated.name}`, () =>
      world.inbox.find(
        ({ to, subject }) => to === person.email && subject === confirmationSubject(dated.name),
      ),
    );

    const words = email.html.replaceAll(/<[^>]*>/g, " ");

    if (wordsFor(dated).some((word) => word.test(words))) {
      checkWords(world, dated, "the email", words);
    } else {
      world.violations.push({
        rule: EMAIL_WITHOUT_DATE,
        found: `The ticket email for ${dated.name} doesn't say when it is`,
      });
    }

    checkCalendarLinks(world, dated, email.html.replaceAll("&amp;", "&"));

    if (dated.slug === "night-market") {
      yield* workFromAbroad(world, here, dates, person.email);
    }
  }

  yield* note(world.ledger, "A visitor and an organiser in New York read today's events");
  world.ledger.reached.add("someone in New York read about an event that is on today");
}, Effect.scoped);

import { showText } from "./typedText.ts";
import { MARKUP_NAME } from "./cast.ts";
import type { EventKey, EventPlan } from "./cast.ts";
import { MOMENTS, causeOf, heldTickets, waitingFor } from "./ledger.ts";
import type { HeldTicket, Ledger, Opening, Outcome, RefusalCause } from "./ledger.ts";
import type { CsvRow } from "./organizer.ts";
import type { FinalState, StoredState } from "./finalState.ts";
import { confirmationSubject, spotOpenedSubject, ticketTokenIn } from "./visitor.ts";

/** What a rule compares: the simulation's own account of the day and what the app ended up with. */
type Evidence<State> = {
  readonly ledger: Ledger;
  readonly events: Record<EventKey, EventPlan>;
  readonly state: State;
};

/** How badly a broken rule hurts people, worst first: `critical` costs them money, a seat or entry, `major` misleads or blocks them, and `minor` is untidy. */
export const SEVERITIES = ["critical", "major", "minor"] as const;

/** A rule as a reader of the report sees it. */
export type RuleInfo = {
  readonly name: string;
  readonly severity: (typeof SEVERITIES)[number];
  /** What someone at the event lives through when this rule is broken. */
  readonly experience: string;
};

/** Something that must be true. `check` returns one sentence for each way it is not. */
export type Rule<State> = RuleInfo & {
  readonly check: (evidence: Evidence<State>) => readonly string[];
};

/** A rule that did not hold, with what was found. */
export type Violation = { readonly rule: RuleInfo; readonly found: string };

const countBy = <A>(items: readonly A[], keyOf: (item: A) => string): Map<string, number> => {
  const counts = new Map<string, number>();

  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);

  return counts;
};

const placeOf = ({ event, email }: { readonly event: EventKey; readonly email: string }) =>
  `${email} at the ${event}`;

function differences(what: string, expected: readonly string[], actual: readonly string[]) {
  const [wanted, found] = [countBy(expected, String), countBy(actual, String)];

  return [...new Set([...wanted.keys(), ...found.keys()])].flatMap((key) => {
    const [should, does] = [wanted.get(key) ?? 0, found.get(key) ?? 0];

    return should === does ? [] : [`${what} for ${key}: expected ${should}, found ${does}`];
  });
}

/** What someone typed into the form, by the column that shows it in the participants export. */
const describePerson = ({ name, answers }: Pick<HeldTicket, "name" | "answers">) => ({
  Name: name,
  ...answers,
});

/** Compares two records cell by cell, where a missing cell counts as empty. */
function differentCells(
  what: string,
  expected: Readonly<Record<string, string>>,
  actual: Readonly<Record<string, string>>,
) {
  return [...new Set([...Object.keys(expected), ...Object.keys(actual)])].flatMap((key) =>
    (expected[key] ?? "") === (actual[key] ?? "")
      ? []
      : [
          `${what}: ${key} is ${showText(actual[key] ?? "")} instead of ${showText(expected[key] ?? "")}`,
        ],
  );
}

/** Seats taken by registrations and by payments that aren't finished. */
function seatsTaken({ registrations, checkouts }: StoredState, key: EventKey): number {
  const unfinished = checkouts.filter(({ event, status }) => event === key && status === "pending");

  /** Voiding a ticket before the event frees its seat for someone else. */
  const stored = registrations.filter(
    ({ event, tickets }) =>
      event === key && !tickets.some(({ restriction }) => restriction === "void"),
  );

  return stored.length + unfinished.length;
}

/** The rule that no event ever has more people than seats, also used by the count kept during the swarm. */
export const OVERSOLD_RULE: Rule<StoredState> = {
  name: "No event is oversold",
  severity: "critical",
  experience: "People with valid tickets turn up to an event that has no room for them.",
  check: ({ ledger, events, state }) =>
    Object.values(events).flatMap(({ key, name, capacity }) => {
      if (capacity === null) return [];

      /** A ticket whose payment the bank took back is void, so its seat may go to someone else. */
      const valid = heldTickets(ledger, key).filter(
        ({ accessToken }) => !ledger.lostPayments.has(accessToken),
      );

      const counts = {
        "stored or held for a payment": seatsTaken(state, key),
        "handed out": valid.length,
      };

      return Object.entries(counts).flatMap(([kind, count]) =>
        count > capacity ? [`${name} has ${count} tickets ${kind} for ${capacity} seats`] : [],
      );
    }),
};

/** Rules about seats and tickets, which hold at any quiet moment of the day. */
export const SEAT_RULES: readonly Rule<StoredState>[] = [
  OVERSOLD_RULE,
  {
    name: "The event page says it is full only when no seat is left",
    severity: "major",
    experience:
      "Visitors are told the event is full when it isn't, or that there is room when there is none.",
    check: ({ events, state }) =>
      Object.values(events).flatMap(({ key, name, capacity }) => {
        if (capacity === null) return [];

        const isFull = seatsTaken(state, key) >= capacity;

        if (state.isFull[key] === isFull) return [];

        return [
          isFull
            ? `${name} shows room when every seat is taken`
            : `${name} shows full with seats free`,
        ];
      }),
  },
  {
    name: "Everyone told they are registered has exactly one ticket, and nobody else does",
    severity: "critical",
    experience:
      "Someone was told they have a ticket and doesn't, or has one they never knew about.",
    check: ({ ledger, events, state }) => {
      const held = Object.values(events).flatMap(({ key }) => heldTickets(ledger, key));

      return [
        ...differences(
          "Tickets",
          held.map((ticket) => `${placeOf(ticket)} (${ticket.accessToken})`),
          state.registrations.flatMap((registration) =>
            registration.tickets.map(
              ({ accessToken }) => `${placeOf(registration)} (${accessToken})`,
            ),
          ),
        ),
        ...differences("Registrations", held.map(placeOf), state.registrations.map(placeOf)),
      ];
    },
  },
  {
    name: "Nobody has two registrations for one event",
    severity: "critical",
    experience: "One person takes two seats without meaning to, and someone else goes without.",
    check: ({ state }) =>
      [...countBy(state.registrations, placeOf)].flatMap(([place, count]) =>
        count > 1 ? [`${place} has ${count} registrations`] : [],
      ),
  },
  {
    name: "Names and answers are stored as they were typed",
    severity: "major",
    experience: "A badge has the wrong name, or the organiser never learns about an allergy.",
    check: ({ ledger, events, state }) => {
      const held = Object.values(events).flatMap(({ key }) => heldTickets(ledger, key));
      const typed = new Map(held.map((ticket) => [ticket.accessToken, ticket]));

      return state.registrations.flatMap(({ event, email, name, answers, tickets }) => {
        const ticket = typed.get(tickets[0]?.accessToken ?? "");

        /** A registration nobody was told about breaks the rule about tickets instead. */
        if (!ticket) return [];

        const stored = describePerson({ name, answers });

        return differentCells(placeOf({ event, email }), describePerson(ticket), stored);
      });
    },
  },
  {
    name: "The waitlist holds everyone still waiting, once each, and nobody else",
    severity: "major",
    experience:
      "Someone loses their place, or the organiser sees people waiting who already have a ticket.",
    check: ({ ledger, events, state }) =>
      Object.values(events).flatMap(({ key }) => {
        const waiting = new Set(waitingFor(ledger, key));
        const served = new Set(heldTickets(ledger, key).map(({ email }) => email));

        const listed = countBy(
          state.waitlist.filter(({ event }) => event === key),
          ({ email }) => email,
        );

        return [...new Set([...waiting, ...listed.keys()])].flatMap((email) => {
          const count = listed.get(email) ?? 0;
          const place = placeOf({ event: key, email });

          if (served.has(email)) return [`${place} has a ticket and is still on the waitlist`];

          if (!waiting.has(email)) return [`${place} is on the waitlist and never joined it`];

          return count === 1 ? [] : [`${place} is on the waitlist ${count} times instead of once`];
        });
      }),
  },
];

/** Rules about the moment registration quietens down, before anyone cancels. */
export const SWARM_RULES: readonly Rule<StoredState>[] = [
  ...SEAT_RULES,
  {
    name: "Nobody is turned away from an event that still has seats",
    severity: "critical",
    experience: "Someone is told the event is full while seats are free.",
    check: ({ ledger, events, state }) =>
      Object.values(events).flatMap(({ key, name, capacity }) => {
        const turnedAway = ledger.waitlisted.filter(({ event }) => event === key).length;
        const left = capacity === null ? 0 : capacity - seatsTaken(state, key);

        return turnedAway > 0 && left > 0
          ? [`${name} sent ${turnedAway} people to the waitlist with ${left} seats left`]
          : [];
      }),
  },
  {
    name: "An event that enough people want fills up",
    severity: "critical",
    experience:
      "People who wanted a seat went home without one, and the organiser is left with empty seats.",
    check: ({ ledger, events, state }) =>
      Object.values(events).flatMap(({ key, name, capacity }) => {
        const here = [...ledger.outcomes.values()].filter(({ event }) => event === key);
        const gaveUp = here.filter(({ outcome }) => outcome === GAVE_UP).length;
        const taken = seatsTaken(state, key);

        return capacity !== null && taken < Math.min(capacity, here.length)
          ? [
              `${name}: ${here.length} people wanted one of ${capacity} seats, and only ${taken} are taken. ${gaveUp} people gave up after being told to wait`,
            ]
          : [];
      }),
  },
];

/** Rules about the moment some people have cancelled at payment. */
export const PAYMENT_RULES: readonly Rule<StoredState>[] = [
  ...SEAT_RULES,
  {
    name: "Cancelling at payment gives the seat back",
    severity: "major",
    experience:
      "People waiting are told a paid event is full because of someone who has already left.",
    check: ({ ledger, state }) =>
      ledger.cancelledPayments.flatMap(({ sessionId, email }) => {
        const held = state.checkouts.find(
          (checkout) => checkout.sessionId === sessionId && checkout.status === "pending",
        );

        return held
          ? [
              `${email} pressed Cancel on the payment page and still holds a seat for another ${Math.round((held.holdEndsAt - state.readAt) / 60_000)} minutes`,
            ]
          : [];
      }),
  },
];

const GAVE_UP: Outcome = "gave up after being told to wait";

/** A ticket and the session it was let in to. */
const entryOf = ({
  accessToken,
  session,
}: {
  readonly accessToken: string | null;
  readonly session: string | null;
}) => `${accessToken} at ${session ?? SESSIONLESS}`;

const yes = (cell: string | undefined) => cell === "TRUE";

const SESSIONLESS = "the door";

/** Sessions a row of the participants export shows as checked in, in either column layout. */
const exportedCheckIns = (row: CsvRow) =>
  Object.entries(row).flatMap(([column, cell]) => {
    if (!yes(cell)) return [];

    if (column === "Checked in") return [SESSIONLESS];

    return column.startsWith("Check-in: ") ? [column.slice("Check-in: ".length)] : [];
  });

const describeRow = (email: string, sessions: readonly string[]) =>
  `${email}, checked in to ${sessions.toSorted().join(" and ") || "nothing"}`;

/** Drops the apostrophe an export puts before text that a spreadsheet would run as a formula. */
const withoutQuote = (cell: string) => cell.replace(/^'(?=[=+\-@])/, "");

/** Cents in the money column of the export, or `NaN` when there is no such column. */
const centsIn = (row: CsvRow) =>
  Math.round(Number(row["Amount kept (NZD)"] ?? row["Amount paid (NZD)"]) * 100);

const TOO_MANY_AT_ONCE = "too many people registering at once";

/** The only right reasons to be turned away at each step. Scans carry their own, one ticket at a time. */
const CAUSES_BY_STEP = new Map<string, readonly RefusalCause[]>([
  [
    "Ask for a verification code",
    [
      "event is busy",
      TOO_MANY_AT_ONCE,
      "too many codes from this network",
      "too many codes across Huia",
      "asked for another code too soon",
    ],
  ],
  ["Enter a wrong verification code", ["wrong verification code"]],
  ["Enter a wrong discount code", ["discount code not recognised"]],
  [
    "Register",
    [TOO_MANY_AT_ONCE, "event is full", "already registered", "a question needs an answer"],
  ],
  [
    "Start a payment",
    [
      TOO_MANY_AT_ONCE,
      "registrations are closed",
      "payment already in progress",
      "Stripe is not answering",
    ],
  ],
  ["Lower the capacity below the people registered", ["capacity below the people registered"]],
  ["Join the waitlist", [TOO_MANY_AT_ONCE, "a spot opened meanwhile"]],
  ["Sign in with SSO", ["too many sign-ins from this network"]],
]);

/** Longest anyone should wait at each step, from what people put up with rather than from how fast the app is today. Solving spam checks is left out, because one computer does it for the whole crowd. */
/** Dashboard steps the organiser repeats through the rush, each timed as `Browser: <step>`. */
export const DASHBOARD_STEPS = {
  participants: "Open the participants during the rush",
  search: "Search the participants during the rush",
  overview: "Open the overview during the rush",
} as const;

const LONGEST_WAIT_SECONDS = {
  "Load the event page": 5,
  "Ask for a verification code": 10,
  "Receive the emailed code": 30,
  Register: 10,
  "Join the waitlist": 10,
  "Start a payment": 10,
  "Load a ticket page": 5,
  "Show the ticket QR code": 5,
  "Scan a ticket": 3,
  [`Browser: ${DASHBOARD_STEPS.participants}`]: 5,
  [`Browser: ${DASHBOARD_STEPS.search}`]: 3,
  [`Browser: ${DASHBOARD_STEPS.overview}`]: 5,
} as const;

/**
 * Compares the "a spot has opened" emails for one event with what the ledger says freed its seats.
 *
 * Each opening lists the people it should email: everyone waiting who hasn't been emailed since they last joined, because the app emails a waitlist entry once and joining again queues it for the next seat.
 * Each of them should hear of it once before the next opening, and nobody else.
 */
function wrongOffers(
  { key, name, slug }: EventPlan,
  allOpenings: readonly Opening[],
  { emails }: FinalState,
): string[] {
  const openings = allOpenings.filter(({ event }) => event === key);
  const offers = emails.filter(({ subject }) => subject === spotOpenedSubject(name));
  const unlinked = offers.filter(({ html }) => !html.includes(`/events/${slug}`));
  const early = offers.filter(({ at }) => at < (openings[0]?.at ?? Number.POSITIVE_INFINITY));

  return [
    ...unlinked.map(({ to }) => `${name}: the offer to ${to} has no link to the event`),
    ...early.map(({ to }) => `${name}: ${to} was offered a spot before any was free`),
    ...openings.flatMap(({ at, how, waiting }, index) => {
      const until = openings[index + 1]?.at ?? Number.POSITIVE_INFINITY;

      const told = countBy(
        offers.filter((offer) => offer.at >= at && offer.at < until),
        ({ to }) => to,
      );

      const missed = waiting.filter((email) => !told.has(email));
      const example = missed[0] === undefined ? "" : `, such as ${missed[0]}`;

      const untold =
        missed.length > 0
          ? [
              `${name}, after ${how}: ${missed.length} of ${waiting.length} people waiting were not told${example}`,
            ]
          : [];

      return untold.concat(
        [...told].flatMap(([email, count]) => {
          if (!waiting.includes(email))
            return [
              `${name}, after ${how}: ${email} was offered a spot and wasn't waiting for one`,
            ];

          return count > 1 ? [`${name}, after ${how}: ${email} was told ${count} times`] : [];
        }),
      );
    }),
  ];
}

/** How late a scheduled email may be. */
const LATEST_SCHEDULED_MS = 30_000;

/** Reads an email as its reader would, without tags and with characters such as `&` as they were typed. */
const readableText = (html: string) =>
  html
    .replaceAll(/<[^>]*>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&");

/** What a ticket really brought in: nothing if it was free or the bank took the payment back. */
const centsKept = (ledger: Ledger, { accessToken, paidCents }: HeldTicket) =>
  ledger.lostPayments.has(accessToken) ? 0 : (paidCents ?? 0);

/** Rules about the whole day, checked once everyone has gone home. */
export const FINAL_RULES: readonly Rule<FinalState>[] = [
  ...SEAT_RULES,
  {
    name: "Every part of the day happened",
    severity: "minor",
    experience:
      "Nothing. The simulation didn't get to try something, so this run says nothing about it.",
    check: ({ ledger }) =>
      MOMENTS.filter((moment) => !ledger.reached.has(moment)).map(
        (moment) =>
          `This run never reached "${moment}", so it proves nothing about it. Use more people or helpers, or fewer seats`,
      ),
  },
  {
    name: "Nothing broke: no page errors, unhandled failures or requests to the internet",
    severity: "major",
    experience: "A page or a background job fails, or shows something it shouldn't.",
    check: ({ ledger, state }) => [
      ...new Set(ledger.problems),
      ...state.failedJobs.map((job) => `A background job failed: ${job}`),
    ],
  },
  {
    name: "Every registration got exactly one confirmation email, with its own ticket link",
    severity: "critical",
    experience: "Someone never gets their ticket by email, gets it twice, or gets someone else's.",
    check: ({ ledger, events, state }) =>
      Object.values(events).flatMap(({ key, name }) => {
        const again = ledger.resends.filter(({ event }) => event === key);
        const tickets = ledger.tickets.filter(({ event }) => event === key);

        const expected = [
          ...tickets,
          ...again.flatMap(({ email }) => tickets.filter((ticket) => ticket.email === email)),
        ];

        return differences(
          "Confirmation emails",
          expected.map(({ email, accessToken }) => `${email} with ticket ${accessToken}`),
          state.emails
            .filter(({ subject }) => subject === confirmationSubject(name))
            .map(({ to, html }) => `${to} with ticket ${ticketTokenIn(html) ?? "missing"}`),
        );
      }),
  },
  {
    name: "A name can't change what an email looks like",
    severity: "critical",
    experience: "Someone types code as their name, and it runs in an email that others trust.",
    check: ({ state }) =>
      state.emails.flatMap(({ to, subject, html }) =>
        html.includes(MARKUP_NAME) ? [`"${subject}" to ${to} contains a name as raw HTML`] : [],
      ),
  },
  {
    name: "Each waitlist entry is told once when a seat frees, and again only after joining again",
    severity: "critical",
    experience:
      "Someone waiting never hears that a seat is free, or people are sent to a seat that isn't there or that they don't need.",
    check: ({ ledger, events, state }) =>
      Object.values(events).flatMap((event) => wrongOffers(event, ledger.openings, state)),
  },
  {
    name: "Nobody who waits as long as they are told is turned away again",
    severity: "critical",
    experience:
      "Someone does exactly what the page says, waits, tries again and is told to wait again, until they give up.",
    check: ({ ledger, events }) =>
      Object.values(events).flatMap(({ key, name }) => {
        const here = ledger.waitsInVain.filter(({ event }) => event === key);

        return [...countBy(here, ({ message }) => message)].map(([message]) => {
          const told = here.filter((wait) => wait.message === message);
          const people = new Set(told.map(({ who }) => who)).size;
          const gaveUp = told.filter((wait) => wait.gaveUp).length;
          const most = Math.max(...told.map(({ waits }) => waits));

          return `${name}: ${people} people waited as told and were refused again, up to ${most} times, and ${gaveUp} gave up: "${message}"`;
        });
      }),
  },
  {
    name: "Nobody waits too long for an answer",
    severity: "major",
    experience: "A page or a scanner hangs for so long that people press again or walk away.",
    check: ({ ledger }) =>
      Object.entries(LONGEST_WAIT_SECONDS).flatMap(([step, limit]) => {
        const runs = ledger.timings.get(step) ?? [];
        const slow = runs.filter((ms) => ms > limit * 1000);

        return slow.length > 0
          ? [
              `"${step}" took more than ${limit} s ${slow.length} times out of ${runs.length}, and up to ${(Math.max(...slow) / 1000).toFixed(1)} s`,
            ]
          : [];
      }),
  },
  {
    name: "A page says so when it is told to slow down",
    severity: "major",
    experience: "Someone presses a button and nothing seems to happen.",
    check: ({ ledger: { browserRefusals } }) =>
      browserRefusals.sent > browserRefusals.shown
        ? [
            `Browsers were told to slow down ${browserRefusals.sent} times and showed it ${browserRefusals.shown} times`,
          ]
        : [],
  },
  {
    name: "Every payment bought a ticket or was refunded, for the price shown",
    severity: "critical",
    experience: "Someone pays and has nothing to show for it, or pays the wrong amount.",
    check: ({ ledger, state }) => {
      const paid = state.stripe.filter(({ paidCents }) => paidCents > 0);

      const unserved = paid.flatMap(({ sessionId, paidCents, refundedCents }) => {
        const checkout = state.checkouts.find((candidate) => candidate.sessionId === sessionId);

        const served = state.registrations.some(
          ({ id, tickets }) => id === checkout?.registrationId && tickets.length === 1,
        );

        if (refundedCents === paidCents) return [];

        return served && checkout?.amountCents === paidCents
          ? []
          : [`Stripe took ${paidCents} cents in ${sessionId} without a matching ticket or refund`];
      });

      return [
        ...unserved,
        ...differences(
          "Payments",
          ledger.payments.map(({ sessionId, cents }) => `${sessionId} of ${cents} cents`),
          paid.map(({ sessionId, paidCents }) => `${sessionId} of ${paidCents} cents`),
        ),
        ...state.checkouts
          .filter(
            ({ sessionId, status, amountCents }) =>
              status === "completed" &&
              amountCents > 0 &&
              !paid.some((payment) => payment.sessionId === sessionId),
          )
          .map(({ sessionId }) => `${sessionId} gave out a ticket that nobody paid for`),
      ];
    },
  },
  {
    name: "No ticket is checked in twice, and every check-in is stored",
    severity: "critical",
    experience: "Two people get in on one ticket, or someone let in is missing from the count.",
    check: ({ ledger, state }) => {
      const accepted = countBy(
        ledger.scans.filter(({ result }) => result.kind === "checked in"),
        entryOf,
      );

      const undone = countBy(ledger.undone, entryOf);

      const standing = [...accepted].map(
        ([key, count]) => [key, count - (undone.get(key) ?? 0)] as const,
      );

      return standing
        .flatMap(([key, count]) => (count > 1 ? [`${key} was let in ${count} times`] : []))
        .concat(
          differences(
            "Stored check-ins",
            standing.flatMap(([key, count]) => (count > 0 ? [key] : [])),
            state.registrations.flatMap(({ event, tickets }) =>
              tickets.flatMap(({ accessToken, checkedInTo }) =>
                checkedInTo.map(
                  (session) =>
                    `${accessToken} at ${event === "conference" ? session : SESSIONLESS}`,
                ),
              ),
            ),
          ),
        );
    },
  },
  {
    name: "Every scan gave the right answer for the right reason",
    severity: "critical",
    experience: "A guest with a good ticket is turned away, or one with a bad ticket is let in.",
    check: ({ ledger }) =>
      ledger.scans.flatMap(({ helper, accessToken, expected, result }) => {
        const answer = result.kind === "refused" ? causeOf(result.message) : result.kind;

        return answer !== null && expected.includes(answer)
          ? []
          : [
              `${helper} scanned ${accessToken ?? "a made-up code"} and saw "${result.kind === "refused" ? result.message : result.kind}", expected ${expected.join(" or ")}`,
            ];
      }),
  },
  {
    name: "Every refusal says clearly why, and for the right reason",
    severity: "major",
    experience: "Someone is turned away and can't tell what to do about it.",
    check: ({ ledger }) =>
      ledger.refusals.flatMap(({ step, cause, message }) =>
        cause === null || !(CAUSES_BY_STEP.get(step) ?? [cause]).includes(cause)
          ? [`"${step}" was refused for the wrong reason or without one: ${message}`]
          : [],
      ),
  },
  {
    name: "Dashboard totals, exports and stored records agree with what happened",
    severity: "major",
    experience: "The organiser plans with wrong numbers.",
    check: ({ ledger, events, state }) =>
      Object.values(events).flatMap(({ key, name }) => {
        const held = heldTickets(ledger, key);
        const rows = state.exports[key];
        const shown = state.dashboards[key];

        const admitted = new Set(
          ledger.scans
            .filter(({ event, result }) => event === key && result.kind === "checked in")
            .map(({ accessToken }) => accessToken),
        );

        const checkInsOf = (ticket: HeldTicket) => [
          ...new Set(
            ledger.scans
              .filter(
                ({ accessToken, result }) =>
                  accessToken === ticket.accessToken && result.kind === "checked in",
              )
              .map(({ session }) => session ?? SESSIONLESS),
          ),
        ];

        const comparisons: [what: string, expected: number, actual: number][] = [
          ["registrations on the dashboard", held.length, shown.registrations],
          ["people checked in on the dashboard", admitted.size, shown.checkedIn],
        ];

        const miscounts = comparisons.flatMap(([what, expected, actual]) =>
          expected === actual ? [] : [`${name}: ${what}: expected ${expected}, found ${actual}`],
        );

        return miscounts.concat(
          differences(
            `${name}: export rows`,
            held.map((ticket) => describeRow(ticket.email, checkInsOf(ticket))),
            rows.map((row) => describeRow(row.Email ?? "", exportedCheckIns(row))),
          ),
        );
      }),
  },
  {
    name: "Names and answers in the participants export are what people typed",
    severity: "major",
    experience: "The organiser caters, seats or greets people from a spreadsheet that is wrong.",
    check: ({ ledger, events, state }) =>
      Object.values(events).flatMap(({ key }) => {
        const rows = new Map(state.exports[key].map((row) => [row.Email, row]));

        return heldTickets(ledger, key).flatMap((ticket) => {
          const row = rows.get(ticket.email);
          const typed = describePerson(ticket);

          /** Someone missing from the export breaks the rule about its rows instead. */
          return row
            ? Object.entries(typed).flatMap(([column, value]) =>
                differentCells(
                  `${placeOf(ticket)}, exported`,
                  { [column]: value },
                  { [column]: withoutQuote(row[column] ?? "") },
                ),
              )
            : [];
        });
      }),
  },
  {
    name: "Revenue is the money the organiser keeps",
    severity: "major",
    experience: "The organiser counts on money that a bank has already taken back.",
    check: ({ ledger, events, state }) =>
      Object.values(events).flatMap(({ key, name, priceCents }) => {
        if (priceCents === 0) return [];

        const held = heldTickets(ledger, key);
        const kept = held.reduce((total, ticket) => total + centsKept(ledger, ticket), 0);
        const shown = state.dashboards[key].revenueCents ?? 0;
        const paidBy = new Map(state.exports[key].map((row) => [row.Email, centsIn(row)]));

        const miscounted =
          shown === kept
            ? []
            : [`${name}: the dashboard shows ${shown} cents, and the organiser keeps ${kept}`];

        return miscounted.concat(
          held.flatMap((ticket) => {
            const exported = paidBy.get(ticket.email);
            const cents = centsKept(ledger, ticket);

            return exported === undefined || exported === cents
              ? []
              : [
                  `${name}: the export says ${ticket.email} paid ${exported} cents, and the organiser keeps ${cents}`,
                ];
          }),
        );
      }),
  },
  {
    name: "Each campaign reached every participant once and nobody else",
    severity: "major",
    experience: "Someone misses the organiser's message, or gets it twice.",
    check: ({ ledger, state }) =>
      ledger.campaigns.flatMap(({ subject, copies, late = [] }) => {
        const textFor = new Map(copies.map(({ to, text }) => [to, text]));

        return differences(
          `Copies of "${subject}"`,
          copies.map(({ to }) => `${to} with their own text`),
          state.emails
            .filter(
              ({ to, ...email }, index, all) =>
                email.subject === subject &&
                (!late.includes(to) ||
                  all.some(
                    (other, before) =>
                      before < index && other.to === to && other.subject === subject,
                  )),
            )
            .map(({ to, html }) => {
              const text = textFor.get(to);
              const isRight = text !== undefined && readableText(html).includes(text);

              return `${to} ${isRight ? "with" : "without"} their own text`;
            }),
        );
      }),
  },
  {
    name: "A scheduled email goes out when it is due",
    severity: "major",
    experience: "People are told about tonight's event in the middle of the night, or not at all.",
    check: ({ ledger, state }) =>
      ledger.scheduledCampaigns.flatMap(({ subject, dueAt, to }) => {
        if (state.readAt < dueAt + LATEST_SCHEDULED_MS) {
          return [`The day ended before "${subject}" was due, so nobody knows whether it went out`];
        }

        const sent = state.emails.filter((email) => email.subject === subject);

        return differences(
          `Copies of "${subject}"`,
          [`${to} on time`],
          sent.map(({ to: email, at }) => {
            const lateMs = at - dueAt;

            return lateMs >= 0 && lateMs < LATEST_SCHEDULED_MS
              ? `${email} on time`
              : `${email} ${Math.round(lateMs / 1000)} s after it was due`;
          }),
        );
      }),
  },
  {
    name: "The audit log lists what staff did",
    severity: "minor",
    experience: "The organisation can't tell who did what.",
    check: ({ ledger, events, state }) => {
      const logged = countBy(state.audit, ({ action }) => action);

      const expected = {
        "Removed registration": ledger.removed.length,
        "Undid check-in": ledger.undone.length,
        "Created event": Object.keys(events).length + ledger.passingEvents.length,
        "Created campaign": ledger.campaigns.length + ledger.scheduledCampaigns.length,
      };

      const miscounts = Object.entries(expected).flatMap(([action, count]) =>
        (logged.get(action) ?? 0) === count
          ? []
          : [`"${action}" appears ${logged.get(action) ?? 0} times, expected ${count}`],
      );

      const ticketIds = new Map(
        state.registrations.flatMap(({ tickets }) =>
          tickets.map(({ accessToken, id }) => [accessToken, id]),
        ),
      );

      return miscounts.concat(
        differences(
          "Logged check-ins",
          ledger.scans
            .filter(({ result }) => result.kind === "checked in")
            .map(
              ({ helper, accessToken }) =>
                `${ticketIds.get(accessToken ?? "") ?? "an unknown ticket"} by ${helper}`,
            ),
          state.audit
            .filter(({ action }) => action === "Checked in ticket")
            .map(({ actor, recordId }) => `${recordId} by ${actor.split(" ")[0] ?? ""}`),
        ),
      );
    },
  },
];

/** Checks every rule and returns each way one is broken, in rule order. */
export function brokenRules<State>(
  rules: readonly Rule<State>[],
  evidence: Evidence<State>,
): Violation[] {
  return rules.flatMap((rule) => rule.check(evidence).map((found) => ({ rule, found })));
}

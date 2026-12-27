import type { EventKey, EventPlan } from "./cast.ts";
import { causeOf, heldTickets } from "./ledger.ts";
import type { Ledger } from "./ledger.ts";
import type { CsvRow } from "./organizer.ts";
import type { FinalState, StoredState } from "./finalState.ts";
import { confirmationSubject, spotOpenedSubject, ticketTokenIn } from "./visitor.ts";

/** What a rule compares: the simulation's own account of the day and what the app ended up with. */
export type Evidence<State> = {
  readonly ledger: Ledger;
  readonly events: Record<EventKey, EventPlan>;
  readonly state: State;
};

/** Something that must be true. `check` returns one sentence for each way it is not. */
export type Rule<State> = {
  readonly name: string;
  readonly check: (evidence: Evidence<State>) => readonly string[];
};

/** A rule that did not hold, with what was found. */
export type Violation = { readonly rule: string; readonly found: string };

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

/** Rules about seats and tickets, which hold at any quiet moment of the day. */
export const SEAT_RULES: readonly Rule<StoredState>[] = [
  {
    name: "No event is oversold",
    check: ({ ledger, events, state }) =>
      Object.values(events).flatMap(({ key, name, capacity }) => {
        if (capacity === null) return [];

        const counts = {
          /** Voiding a ticket before the event frees its seat for someone else. */
          stored: state.registrations.filter(
            ({ event, tickets }) =>
              event === key && !tickets.some(({ restriction }) => restriction === "void"),
          ).length,
          "handed out": heldTickets(ledger, key).length,
        };

        return Object.entries(counts).flatMap(([kind, count]) =>
          count > capacity ? [`${name} has ${count} tickets ${kind} for ${capacity} seats`] : [],
        );
      }),
  },
  {
    name: "Everyone told they are registered has exactly one ticket, and nobody else does",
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
    name: "Everyone told they are on the waitlist is on it once",
    check: ({ ledger, state }) =>
      differences(
        "Waitlist places",
        [...new Set(ledger.waitlisted.map(placeOf))].filter(
          (place) => !ledger.tickets.some((ticket) => placeOf(ticket) === place),
        ),
        state.waitlist
          .map(placeOf)
          .filter((place) => !ledger.tickets.some((ticket) => placeOf(ticket) === place)),
      ),
  },
];

/** Rules about the moment registration quietens down, before anyone cancels. */
export const SWARM_RULES: readonly Rule<StoredState>[] = [
  ...SEAT_RULES,
  {
    name: "Nobody is turned away from a free event that still has seats",
    check: ({ ledger, events, state }) =>
      Object.values(events).flatMap(({ key, name, capacity, priceCents }) => {
        const taken = state.registrations.filter(({ event }) => event === key).length;
        const turnedAway = ledger.waitlisted.filter(({ event }) => event === key).length;

        return capacity !== null && priceCents === 0 && turnedAway > 0 && taken < capacity
          ? [
              `${name} sent ${turnedAway} people to the waitlist with ${capacity - taken} seats left`,
            ]
          : [];
      }),
  },
];

/** Rules about the moment freed spots have been offered, before anyone takes one up. */
export const OFFER_RULES: readonly Rule<StoredState>[] = [
  {
    name: "Freed spots are offered in the order people joined the waitlist",
    check: ({ events, state }) =>
      Object.values(events).flatMap(({ key, name }) => {
        const line = state.waitlist
          .filter(({ event }) => event === key)
          .toSorted((a, b) => a.joinedAt - b.joinedAt);

        const subject = spotOpenedSubject(name);

        const offered = new Set(
          state.emails.flatMap((email) => (email.subject === subject ? [email.to] : [])),
        );

        const lastEmailed = line.findLastIndex(({ emailed }) => emailed);

        const skipped = line
          .slice(0, Math.max(0, lastEmailed))
          .filter(({ emailed }) => !emailed)
          .map(
            ({ email }) => `${name}: ${email} was skipped while someone behind them got an offer`,
          );

        const missing = line
          .filter(({ email, emailed }) => emailed && !offered.has(email))
          .map(({ email }) => `${name}: ${email} is marked as offered a spot but got no email`);

        return skipped.concat(missing);
      }),
  },
];

const yes = (cell: string | undefined) => cell === "TRUE";

/** Whether a row of the participants export shows any check-in, in either column layout. */
const exportedCheckIns = (row: CsvRow) =>
  Object.entries(row).filter(
    ([column, cell]) => /^Checked in$|^Check-in: /.test(column) && yes(cell),
  ).length;

const SESSIONLESS = "the door";

/** Rules about the whole day, checked once everyone has gone home. */
export const FINAL_RULES: readonly Rule<FinalState>[] = [
  ...SEAT_RULES,
  {
    name: "Nothing broke: no page errors, unhandled failures or requests to the internet",
    check: ({ ledger, state }) => [
      ...new Set(ledger.problems),
      ...state.failedJobs.map((job) => `A background job failed: ${job}`),
    ],
  },
  {
    name: "Every registration got exactly one confirmation email, with its own ticket link",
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
    name: "Every payment bought a ticket or was refunded, for the price shown",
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
    check: ({ ledger, state }) => {
      const accepted = ledger.scans.filter(({ result }) => result.kind === "checked in");

      return differences(
        "Check-ins",
        [
          ...new Set(
            accepted.map((scan) => `${scan.accessToken} at ${scan.session ?? SESSIONLESS}`),
          ),
        ],
        accepted.map((scan) => `${scan.accessToken} at ${scan.session ?? SESSIONLESS}`),
      ).concat(
        differences(
          "Stored check-ins",
          accepted.map((scan) => `${scan.accessToken} at ${scan.session ?? SESSIONLESS}`),
          state.registrations.flatMap(({ event, tickets }) =>
            tickets.flatMap(({ accessToken, checkedInTo }) =>
              checkedInTo.map(
                (session) => `${accessToken} at ${event === "conference" ? session : SESSIONLESS}`,
              ),
            ),
          ),
        ),
      );
    },
  },
  {
    name: "Every scan gave the right answer for the right reason",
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
    name: "Every refusal says clearly why",
    check: ({ ledger }) =>
      ledger.refusals.flatMap(({ step, cause, message }) =>
        cause === null ? [`"${step}" was refused with an unexplained message: ${message}`] : [],
      ),
  },
  {
    name: "Dashboard totals, exports and stored records agree with what happened",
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

        const checkIns = ledger.scans.filter(
          ({ event, result }) => event === key && result.kind === "checked in",
        ).length;

        const revenue = held.reduce((total, { paidCents }) => total + (paidCents ?? 0), 0);

        const comparisons: [what: string, expected: number, actual: number][] = [
          ["registrations on the dashboard", held.length, shown.registrations],
          ["people checked in on the dashboard", admitted.size, shown.checkedIn],
          ["rows in the export", held.length, rows.length],
          [
            "check-ins in the export",
            checkIns,
            rows.reduce((total, row) => total + exportedCheckIns(row), 0),
          ],
        ];

        if (key === "dinner") {
          comparisons.push(
            ["cents of revenue on the dashboard", revenue, shown.revenueCents ?? Number.NaN],
            [
              "cents paid in the export",
              revenue,
              Math.round(
                rows.reduce((total, row) => total + Number(row["Amount paid (NZD)"] ?? 0), 0) * 100,
              ),
            ],
          );
        }

        const miscounts = comparisons.flatMap(([what, expected, actual]) =>
          expected === actual ? [] : [`${name}: ${what}: expected ${expected}, found ${actual}`],
        );

        return miscounts.concat(
          differences(
            `${name}: export rows`,
            held.map(({ email }) => email),
            rows.map((row) => row.Email ?? ""),
          ),
        );
      }),
  },
  {
    name: "Each campaign reached every participant once and nobody else",
    check: ({ ledger, state }) =>
      ledger.campaigns.flatMap(({ subject, to }) =>
        differences(
          `Copies of "${subject}"`,
          to,
          state.emails.filter((email) => email.subject === subject).map((email) => email.to),
        ),
      ),
  },
  {
    name: "The audit log lists what staff did",
    check: ({ ledger, state }) => {
      const logged = countBy(state.auditActions, String);

      const expected = {
        "Checked in ticket": ledger.scans.filter(({ result }) => result.kind === "checked in")
          .length,
        "Removed registration": ledger.removed.length,
        "Created event": 3,
        "Created campaign": ledger.campaigns.length,
      };

      return Object.entries(expected).flatMap(([action, count]) =>
        logged.get(action) === count || (count === 0 && !logged.has(action))
          ? []
          : [`"${action}" appears ${logged.get(action) ?? 0} times, expected ${count}`],
      );
    },
  },
];

/** Checks every rule and returns each way one is broken, in rule order. */
export function brokenRules<State>(
  rules: readonly Rule<State>[],
  evidence: Evidence<State>,
): Violation[] {
  return rules.flatMap(({ name, check }) =>
    check(evidence).map((found) => ({ rule: name, found })),
  );
}

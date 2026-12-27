import { describe, expect, it } from "vite-plus/test";
import { itemAt } from "@/shared/item-at-test-helper";
import { PROFILES, planEvents } from "./cast.ts";
import type { FinalState } from "./finalState.ts";
import { MOMENTS, newLedger } from "./ledger.ts";
import type { HeldTicket, Ledger } from "./ledger.ts";
import { FINAL_RULES, OFFER_RULES, SWARM_RULES, brokenRules } from "./rules.ts";
import type { Rule } from "./rules.ts";
import { confirmationSubject, spotOpenedSubject } from "./visitor.ts";

type Writable<T> =
  T extends Map<infer Key, infer Value>
    ? Map<Key, Value>
    : T extends Set<infer Member>
      ? Set<Member>
      : T extends object
        ? { -readonly [Key in keyof T]: Writable<T[Key]> }
        : T;

type Day = { ledger: Writable<Ledger>; state: Writable<FinalState> };

const events = planEvents({ ...PROFILES.small, fairSeats: 2, dinnerSeats: 2 });

const FAIR_GOERS: HeldTicket[] = ["ana", "ben"].map((name) => ({
  event: "fair",
  email: `${name}@example.org`,
  accessToken: `token-${name}`,
  paidCents: null,
}));

const DINER: HeldTicket = {
  event: "dinner",
  email: "dee@example.org",
  accessToken: "token-dee",
  paidCents: 4_500,
};

const TICKETS = [...FAIR_GOERS, DINER];

const row = (email: string, checkedIn: string, paid = "") => ({
  Email: email,
  "Checked in": checkedIn,
  "Amount paid (NZD)": paid,
});

/** A small day on which everything went right: two seats taken at the fair, one paid dinner and one person waiting. */
function goodDay(): Day {
  const ledger: Writable<Ledger> = {
    ...newLedger(0),
    reached: new Set(MOMENTS),
    tickets: structuredClone(TICKETS),
    waitlisted: [{ event: "fair", email: "wes@example.org" }],
    payments: [{ event: "dinner", email: DINER.email, sessionId: "cs_1", cents: 4_500 }],
    campaigns: [{ event: "fair", subject: "Hello", to: FAIR_GOERS.map(({ email }) => email) }],
    scans: [
      {
        event: "fair",
        session: null,
        accessToken: "token-ana",
        helper: "Hana",
        expected: ["checked in"],
        result: { kind: "checked in" },
      },
    ],
  };

  const state: Writable<FinalState> = {
    registrations: TICKETS.map(({ event, email, accessToken }) => ({
      id: `registration-${email}`,
      event,
      email,
      tickets: [
        {
          accessToken,
          restriction: null,
          checkedInTo: accessToken === "token-ana" ? ["Session 1"] : [],
        },
      ],
    })),
    checkouts: [
      {
        event: "dinner",
        sessionId: "cs_1",
        status: "completed",
        amountCents: 4_500,
        registrationId: `registration-${DINER.email}`,
      },
    ],
    waitlist: [{ event: "fair", email: "wes@example.org", joinedAt: 1, emailed: false }],
    emails: [
      ...TICKETS.map(({ event, email, accessToken }) => ({
        to: email,
        subject: confirmationSubject(events[event].name),
        html: `<a href="http://localhost/t/${accessToken}">Ticket</a>`,
      })),
      ...FAIR_GOERS.map(({ email }) => ({ to: email, subject: "Hello", html: "" })),
    ],
    stripe: [{ sessionId: "cs_1", paidCents: 4_500, refundedCents: 0 }],
    dashboards: {
      fair: { registrations: 2, checkedIn: 1, revenueCents: null },
      dinner: { registrations: 1, checkedIn: 0, revenueCents: 4_500 },
      conference: { registrations: 0, checkedIn: 0, revenueCents: null },
    },
    exports: {
      fair: [row("ana@example.org", "TRUE"), row("ben@example.org", "FALSE")],
      dinner: [row(DINER.email, "FALSE", "45.00")],
      conference: [],
    },
    audit: [
      { actor: "Ada Admin", action: "Created event" },
      { actor: "Ada Admin", action: "Created event" },
      { actor: "Ada Admin", action: "Created event" },
      { actor: "Hana Helper", action: "Checked in ticket" },
      { actor: "Ada Admin", action: "Created campaign" },
    ],
    failedJobs: [],
  };

  return { ledger, state };
}

function broken(rules: readonly Rule<FinalState>[], spoil: (day: Day) => void): string[] {
  const day = goodDay();

  spoil(day);

  return [...new Set(brokenRules(rules, { ...day, events }).map(({ rule }) => rule))];
}

const extraRegistration = (email: string) => ({
  id: `registration-${email}`,
  event: "fair" as const,
  email,
  tickets: [{ accessToken: `token-${email}`, restriction: null, checkedInTo: [] }],
});

const offerOf = (email: string) => ({
  to: email,
  subject: spotOpenedSubject(events.fair.name),
  html: "",
});

describe("event day rules", () => {
  it.each([
    ["the final rules", FINAL_RULES],
    ["the rules after the swarm", SWARM_RULES],
    ["the rules after an offer", OFFER_RULES],
  ])("find nothing wrong with a good day: %s", (_name, rules) => {
    expect(broken(rules, () => undefined)).toEqual([]);
  });

  it.each<[rule: string, how: string, spoil: (day: Day) => void]>([
    [
      "No event is oversold",
      "a third ticket exists for two seats",
      ({ state }) => state.registrations.push(extraRegistration("cat@example.org")),
    ],
    [
      "Everyone told they are registered has exactly one ticket, and nobody else does",
      "a registration has two tickets",
      ({ state }) => {
        const { tickets } = itemAt(state.registrations, 0);

        tickets.push({ ...itemAt(tickets, 0), accessToken: "token-second" });
      },
    ],
    [
      "Everyone told they are registered has exactly one ticket, and nobody else does",
      "someone told they are registered is not stored",
      ({ state }) => state.registrations.splice(0, 1),
    ],
    [
      "Everyone told they are on the waitlist is on it once",
      "a waitlist entry is lost",
      ({ state }) => state.waitlist.splice(0),
    ],
    [
      "Nothing broke: no page errors, unhandled failures or requests to the internet",
      "a page threw an error",
      ({ ledger }) => ledger.problems.push("page error"),
    ],
    [
      "Nothing broke: no page errors, unhandled failures or requests to the internet",
      "a background job failed",
      ({ state }) => state.failedJobs.push("emails: timed out"),
    ],
    [
      "Every registration got exactly one confirmation email, with its own ticket link",
      "a confirmation is sent twice",
      ({ state }) => state.emails.push(itemAt(state.emails, 0)),
    ],
    [
      "Every registration got exactly one confirmation email, with its own ticket link",
      "a confirmation links to someone else's ticket",
      ({ state }) => {
        itemAt(state.emails, 0).html = itemAt(state.emails, 1).html;
      },
    ],
    [
      "Every payment bought a ticket or was refunded, for the price shown",
      "a payment has no ticket",
      ({ state }) => {
        itemAt(state.checkouts, 0).registrationId = null;
      },
    ],
    [
      "Every payment bought a ticket or was refunded, for the price shown",
      "a ticket was given out without a payment",
      ({ state }) => {
        itemAt(state.stripe, 0).paidCents = 0;
      },
    ],
    [
      "No ticket is checked in twice, and every check-in is stored",
      "two doors both said yes to one ticket",
      ({ ledger }) => ledger.scans.push(itemAt(ledger.scans, 0)),
    ],
    [
      "No ticket is checked in twice, and every check-in is stored",
      "a check-in is not stored",
      ({ state }) => itemAt(itemAt(state.registrations, 0).tickets, 0).checkedInTo.splice(0),
    ],
    [
      "Every scan gave the right answer for the right reason",
      "a void ticket is refused as expired",
      ({ ledger }) =>
        ledger.scans.push({
          ...itemAt(ledger.scans, 0),
          accessToken: "token-ben",
          expected: ["ticket void"],
          result: { kind: "refused", message: "Ticket QR code has expired" },
        }),
    ],
    [
      "Every refusal says clearly why, and for the right reason",
      "a refusal explains nothing",
      ({ ledger }) =>
        ledger.refusals.push({ step: "Register", message: "Server Error", cause: null }),
    ],
    [
      "Dashboard totals, exports and stored records agree with what happened",
      "the dashboard misses a registration",
      ({ state }) => {
        state.dashboards.fair.registrations = 1;
      },
    ],
    [
      "Dashboard totals, exports and stored records agree with what happened",
      "the export shows the wrong amount",
      ({ state }) => {
        itemAt(state.exports.dinner, 0)["Amount paid (NZD)"] = "4.50";
      },
    ],
    [
      "Each campaign reached every participant once and nobody else",
      "someone gets the campaign twice",
      ({ state }) => state.emails.push(itemAt(state.emails, 3)),
    ],
    [
      "The audit log lists what staff did",
      "a check-in is missing from the audit log",
      ({ state }) => state.audit.splice(3, 1),
    ],
    [
      "The audit log lists what staff did",
      "a check-in is logged under another helper",
      ({ state }) => {
        itemAt(state.audit, 3).actor = "Wiremu Helper";
      },
    ],
    [
      "No event is oversold",
      "unfinished payments hold more seats than there are",
      ({ state }) => {
        const [paid] = state.checkouts;

        if (paid)
          state.checkouts.push(
            { ...paid, sessionId: "cs_2", status: "pending" },
            { ...paid, sessionId: "cs_3", status: "pending" },
          );
      },
    ],
    [
      "Every part of the day happened",
      "the camera scan was skipped",
      ({ ledger }) => ledger.reached.delete("a real browser scanned a ticket with its camera"),
    ],
    [
      "Every refusal says clearly why, and for the right reason",
      "a wrong verification code is blamed on the discount code",
      ({ ledger }) =>
        ledger.refusals.push({
          step: "Enter a wrong verification code",
          message: "This discount code is invalid or can't be used",
          cause: "discount code not recognised",
        }),
    ],
    [
      "Dashboard totals, exports and stored records agree with what happened",
      "the export gives one person's check-in to another",
      ({ state }) => {
        itemAt(state.exports.fair, 0)["Checked in"] = "FALSE";
        itemAt(state.exports.fair, 1)["Checked in"] = "TRUE";
      },
    ],
  ])("report '%s' when %s", (rule, _how, spoil) => {
    expect(broken(FINAL_RULES, spoil)).toContain(rule);
  });

  it("lets a voided ticket's seat go to someone else", () => {
    const rules = broken(FINAL_RULES, ({ ledger, state }) => {
      itemAt(itemAt(state.registrations, 1).tickets, 0).restriction = "void";
      state.registrations.push(extraRegistration("cat@example.org"));
      ledger.tickets.splice(1, 1);
    });

    expect(rules).not.toContain("No event is oversold");
  });

  it("reports people sent to the waitlist while seats are free", () => {
    expect(
      broken(SWARM_RULES, ({ ledger, state }) => {
        ledger.tickets.splice(1, 1);
        state.registrations.splice(1, 1);
      }),
    ).toEqual(["Nobody is turned away from a free event that still has seats"]);
  });

  it("reports a freed spot offered to someone further back in the line", () => {
    expect(
      broken(OFFER_RULES, ({ state }) => {
        state.waitlist.push({
          event: "fair",
          email: "xia@example.org",
          joinedAt: 2,
          emailed: true,
        });
        state.emails.push(offerOf("xia@example.org"));
      }),
    ).toEqual(["Freed spots are offered to everyone waiting, once each, with nobody skipped"]);
  });

  it("reports someone waiting who is not offered a seat the organiser freed", () => {
    expect(
      broken(OFFER_RULES, ({ ledger }) => {
        ledger.removed.push(itemAt(FAIR_GOERS, 0));
      }),
    ).toEqual(["Freed spots are offered to everyone waiting, once each, with nobody skipped"]);
  });

  it("reports an offer that is recorded but was never emailed", () => {
    expect(
      broken(OFFER_RULES, ({ state }) => {
        itemAt(state.waitlist, 0).emailed = true;
      }),
    ).toEqual(["Freed spots are offered to everyone waiting, once each, with nobody skipped"]);
  });
});

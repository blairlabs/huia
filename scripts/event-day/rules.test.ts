import { describe, expect, it } from "vite-plus/test";
import { itemAt } from "@/shared/item-at-test-helper";
import { MARKUP_NAME, PROFILES, planEvents } from "./cast.ts";
import type { FinalState } from "./finalState.ts";
import { MOMENTS, newLedger, queuedFor } from "./ledger.ts";
import type { HeldTicket, Ledger } from "./ledger.ts";
import { FINAL_RULES, PAYMENT_RULES, SWARM_RULES, brokenRules } from "./rules.ts";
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
  name,
  answers: { "Dietary requirements": `${name} eats everything` },
  accessToken: `token-${name}`,
  paidCents: null,
}));

const DINER: HeldTicket = {
  event: "dinner",
  email: "dee@example.org",
  name: "dee",
  answers: {},
  accessToken: "token-dee",
  paidCents: 4_500,
};

const TICKETS = [...FAIR_GOERS, DINER];

const row = (email: string, checkedIn: string, paid = "") => ({
  Email: email,
  Name: email.split("@")[0] ?? "",
  "Dietary requirements": `${email.split("@")[0]} eats everything`,
  "Checked in": checkedIn,
  "Amount paid (NZD)": paid,
});

/** A small day on which everything went right: two seats taken at the fair, one paid dinner and one person waiting. */
function goodDay(): Day {
  const ledger: Writable<Ledger> = {
    ...newLedger(0),
    openings: [],
    reached: new Set(MOMENTS),
    tickets: structuredClone(TICKETS),
    waitlisted: [{ event: "fair", email: "wes@example.org", at: 0 }],
    payments: [{ event: "dinner", email: DINER.email, sessionId: "cs_1", cents: 4_500 }],
    campaigns: [
      {
        event: "fair",
        subject: "Hello",
        copies: FAIR_GOERS.map(({ email }) => ({ to: email, text: "See you" })),
      },
    ],
    scheduledCampaigns: [{ subject: "Tonight", dueAt: -60_000, to: "ana@example.org" }],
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
    readAt: 0,
    isFull: { fair: true, dinner: false, conference: false, tasting: false, workshop: false },
    registrations: TICKETS.map(({ event, email, name, answers, accessToken }) => ({
      id: `registration-${email}`,
      event,
      email,
      name,
      answers: { ...answers },
      tickets: [
        {
          id: `id-${accessToken}`,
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
        holdEndsAt: 0,
        registrationId: `registration-${DINER.email}`,
      },
    ],
    waitlist: [{ event: "fair", email: "wes@example.org" }],
    emails: [
      ...TICKETS.map(({ event, email, accessToken }) => ({
        at: 0,
        to: email,
        subject: confirmationSubject(events[event].name),
        html: `<a href="http://localhost/t/${accessToken}">Ticket</a>`,
      })),
      ...FAIR_GOERS.map(({ email }) => ({
        at: 0,
        to: email,
        subject: "Hello",
        html: "See you",
      })),
      { at: -59_000, to: "ana@example.org", subject: "Tonight", html: "See you tonight" },
    ],
    stripe: [{ sessionId: "cs_1", paidCents: 4_500, refundedCents: 0 }],
    dashboards: {
      fair: { registrations: 2, checkedIn: 1, revenueCents: null },
      dinner: { registrations: 1, checkedIn: 0, revenueCents: 4_500 },
      conference: { registrations: 0, checkedIn: 0, revenueCents: null },
      tasting: { registrations: 0, checkedIn: 0, revenueCents: 0 },
      workshop: { registrations: 0, checkedIn: 0, revenueCents: 0 },
    },
    exports: {
      fair: [row("ana@example.org", "TRUE"), row("ben@example.org", "FALSE")],
      dinner: [row(DINER.email, "FALSE", "45.00")],
      conference: [],
      tasting: [],
      workshop: [],
    },
    audit: [
      { actor: "Ada Admin", action: "Created event", recordId: "" },
      { actor: "Ada Admin", action: "Created event", recordId: "" },
      { actor: "Ada Admin", action: "Created event", recordId: "" },
      { actor: "Ada Admin", action: "Created event", recordId: "" },
      { actor: "Ada Admin", action: "Created event", recordId: "" },
      { actor: "Hana Helper", action: "Checked in ticket", recordId: "id-token-ana" },
      { actor: "Ada Admin", action: "Created campaign", recordId: "" },
      { actor: "Ada Admin", action: "Created campaign", recordId: "" },
    ],
    failedJobs: [],
  };

  return { ledger, state };
}

function broken(rules: readonly Rule<FinalState>[], spoil: (day: Day) => void): string[] {
  const day = goodDay();

  spoil(day);

  return [...new Set(brokenRules(rules, { ...day, events }).map(({ rule }) => rule.name))];
}

const extraRegistration = (email: string) => ({
  id: `registration-${email}`,
  event: "fair" as const,
  email,
  name: "cat",
  answers: {},
  tickets: [
    { id: `id-${email}`, accessToken: `token-${email}`, restriction: null, checkedInTo: [] },
  ],
});

const offerOf = (email: string, at: number) => ({
  at,
  to: email,
  subject: spotOpenedSubject(events.fair.name),
  html: `<a href="http://localhost/events/${events.fair.slug}">Register</a>`,
});

const opening = (at: number, waiting: string[]) => ({
  event: "fair" as const,
  at,
  how: "a deleted registration",
  waiting,
});

describe("event day rules", () => {
  it.each([
    ["the final rules", FINAL_RULES],
    ["the rules after the swarm", SWARM_RULES],
    ["the rules after payments fall through", PAYMENT_RULES],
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
      "The waitlist holds everyone still waiting, once each, and nobody else",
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
      "Revenue is the money the organiser keeps",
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
      "Each campaign reached every participant once and nobody else",
      "someone who registered during the sending gets it twice",
      ({ ledger, state }) => {
        const campaign = itemAt(ledger.campaigns, 0);

        ledger.campaigns[0] = { ...campaign, late: ["cat@example.org"] };
        state.emails.push(
          { at: 0, to: "cat@example.org", subject: campaign.subject, html: "See you" },
          { at: 1, to: "cat@example.org", subject: campaign.subject, html: "See you" },
        );
      },
    ],
    [
      "A scheduled email goes out when it is due",
      "it goes out an hour late",
      ({ state }) => {
        const index = state.emails.findIndex(({ subject }) => subject === "Tonight");

        state.emails.splice(index, 1, { ...itemAt(state.emails, index), at: 3_660_000 });
      },
    ],
    [
      "A scheduled email goes out when it is due",
      "it never goes out",
      ({ state }) => {
        state.emails.splice(
          state.emails.findIndex(({ subject }) => subject === "Tonight"),
          1,
        );
      },
    ],
    [
      "The audit log lists what staff did",
      "a check-in is missing from the audit log",
      ({ state }) => state.audit.splice(5, 1),
    ],
    [
      "The audit log lists what staff did",
      "a check-in is logged under another helper",
      ({ state }) => {
        itemAt(state.audit, 5).actor = "Wiremu Helper";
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
      "The event page says it is full only when no seat is left",
      "an expired payment keeps its seat",
      ({ state }) => {
        state.isFull.dinner = true;
      },
    ],
    [
      "The waitlist holds everyone still waiting, once each, and nobody else",
      "someone with a ticket is still on it",
      ({ state }) => state.waitlist.push({ event: "fair", email: "ana@example.org" }),
    ],
    [
      "A name can't change what an email looks like",
      "a confirmation shows a name as HTML",
      ({ state }) => {
        itemAt(state.emails, 0).html += MARKUP_NAME;
      },
    ],
    [
      "No ticket is checked in twice, and every check-in is stored",
      "an undone check-in is still stored",
      ({ ledger }) => ledger.undone.push({ accessToken: "token-ana", session: null }),
    ],
    [
      "Nobody has two registrations for one event",
      "a double-click made two tickets and told the person about both",
      ({ ledger, state }) => {
        ledger.tickets.push({ ...DINER, accessToken: "token-dee-2" });
        state.registrations.push({
          ...extraRegistration(DINER.email),
          event: "dinner",
          tickets: [{ id: "id-2", accessToken: "token-dee-2", restriction: null, checkedInTo: [] }],
        });
      },
    ],
    [
      "Names and answers are stored as they were typed",
      "an answer is stored under the wrong person",
      ({ state }) => {
        itemAt(state.registrations, 0).answers["Dietary requirements"] = "ben eats everything";
      },
    ],
    [
      "Names and answers in the participants export are what people typed",
      "the export leaves an answer out",
      ({ state }) => {
        itemAt(state.exports.fair, 0)["Dietary requirements"] = "";
      },
    ],
    [
      "Revenue is the money the organiser keeps",
      "a payment the bank took back is still counted",
      ({ ledger }) => ledger.lostPayments.add(DINER.accessToken),
    ],
    [
      "Each campaign reached every participant once and nobody else",
      "a campaign arrives empty",
      ({ state }) => {
        itemAt(state.emails, 3).html = "";
      },
    ],
    [
      "Nobody who waits as long as they are told is turned away again",
      "someone gives up after waiting a minute twice",
      ({ ledger }) =>
        ledger.waitsInVain.push({
          event: "fair",
          who: "fair-1",
          message: "Please try again in a minute.",
          waits: 2,
          gaveUp: true,
        }),
    ],
    [
      "Nobody waits too long for an answer",
      "one scan in four hangs",
      ({ ledger }) => ledger.timings.set("Scan a ticket", [100, 100, 100, 3_100]),
    ],
    [
      "A page says so when it is told to slow down",
      "a refusal is only in the console",
      ({ ledger }) => {
        ledger.browserRefusals.sent = 1;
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

  it("reports people sent to the waitlist while seats are free, and that the seats stay empty", () => {
    expect(
      broken(SWARM_RULES, ({ ledger, state }) => {
        ledger.tickets.splice(1, 1);
        state.registrations.splice(1, 1);
        state.isFull.fair = false;

        for (const who of ["ana", "ben", "wes"]) {
          ledger.outcomes.set(who, { event: "fair", outcome: "registered" });
        }
      }),
    ).toEqual([
      "Nobody is turned away from an event that still has seats",
      "An event that enough people want fills up",
    ]);
  });

  it("reports a seat that is still held after someone cancelled at payment", () => {
    expect(
      broken(PAYMENT_RULES, ({ ledger, state }) => {
        ledger.cancelledPayments.push({ sessionId: "cs_2", email: "eli@example.org" });
        state.checkouts.push({
          ...itemAt(state.checkouts, 0),
          sessionId: "cs_2",
          status: "pending",
          registrationId: null,
        });
        state.isFull.dinner = true;
      }),
    ).toEqual(["Cancelling at payment gives the seat back"]);
  });

  const [wes, xia] = ["wes@example.org", "xia@example.org"];

  it.each<
    [how: string, openings: ReturnType<typeof opening>[], offers: ReturnType<typeof offerOf>[]]
  >([
    ["nobody waiting is told", [opening(1, [wes])], []],
    ["one of two people is skipped", [opening(1, [wes, xia])], [offerOf(xia, 2)]],
    ["someone is told twice", [opening(1, [wes])], [offerOf(wes, 2), offerOf(wes, 3)]],
    [
      "the second freed seat is kept quiet",
      [opening(1, [wes]), opening(5, [wes])],
      [offerOf(wes, 2)],
    ],
    [
      "someone is told while the event is full",
      [opening(4, [wes])],
      [offerOf(wes, 2), offerOf(wes, 5)],
    ],
    ["someone who isn't waiting is told", [opening(1, [wes])], [offerOf(wes, 2), offerOf(xia, 2)]],
    ["an offer has no link", [opening(1, [wes])], [{ ...offerOf(wes, 2), html: "" }]],
  ])("reports an offer that goes wrong: %s", (_how, openings, offers) => {
    expect(
      broken(FINAL_RULES, ({ ledger, state }) => {
        ledger.openings.push(...structuredClone(openings));
        state.emails.push(...offers);
      }),
    ).toEqual([
      "Each waitlist entry is told once when a seat frees, and again only after joining again",
    ]);
  });

  it("accepts a second offer to someone who joined again after the first", () => {
    expect(
      broken(FINAL_RULES, ({ ledger, state }) => {
        ledger.openings.push(opening(1, [wes]), opening(5, [wes]));
        state.emails.push(offerOf(wes, 2), offerOf(wes, 6));
      }),
    ).toEqual([]);
  });
});

describe("queuedFor", () => {
  const ledger = newLedger(0);
  const [wes, xia] = ["wes@example.org", "xia@example.org"];

  ledger.waitlisted.push(
    { event: "fair", email: wes, at: 1 },
    { event: "fair", email: xia, at: 1 },
  );

  it("queues everyone waiting who hasn't been emailed", () => {
    expect(queuedFor(ledger, "fair", [])).toEqual([wes, xia]);
  });

  it("leaves out someone already emailed", () => {
    expect(queuedFor(ledger, "fair", [{ to: wes, at: 2 }])).toEqual([xia]);
  });

  it("queues someone again once they join after the email", () => {
    const rejoined = structuredClone(ledger);

    rejoined.waitlisted.push({ event: "fair", email: wes, at: 3 });

    expect(queuedFor(rejoined, "fair", [{ to: wes, at: 2 }])).toEqual([wes, xia]);
  });
});

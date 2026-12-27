/// <reference types="node" />
import { readFile } from "node:fs/promises";
import { Effect, Schema } from "effect";
import type { Page } from "playwright-core";
import { inTab } from "./browser.ts";
import type { EventKey } from "./cast.ts";
import { exportAuditLog, exportParticipants, readDashboard } from "./organizer.ts";
import type { CsvRow, DashboardTotals } from "./organizer.ts";
import { readFailedJobs, readTable } from "./world.ts";
import type { World } from "./world.ts";

/** A registration as stored, joined to its event and tickets. */
export type StoredRegistration = {
  readonly id: string;
  readonly event: EventKey;
  readonly email: string;
  readonly tickets: readonly {
    readonly accessToken: string;
    readonly restriction: "suspended" | "void" | null;
    /** Names of the sessions this ticket is checked in to; an event without sessions uses its single default one. */
    readonly checkedInTo: readonly string[];
  }[];
};

/** Everything the rules compare with the ledger. */
export type FinalState = {
  readonly registrations: readonly StoredRegistration[];
  readonly checkouts: readonly {
    readonly event: EventKey;
    readonly sessionId: string;
    readonly status: "pending" | "completed" | "expired" | "refunded";
    readonly amountCents: number;
    readonly registrationId: string | null;
  }[];
  readonly waitlist: readonly {
    readonly event: EventKey;
    readonly email: string;
    readonly joinedAt: number;
    readonly emailed: boolean;
  }[];
  readonly emails: readonly {
    readonly to: string;
    readonly subject: string;
    readonly html: string;
  }[];
  readonly stripe: readonly {
    readonly sessionId: string;
    readonly paidCents: number;
    readonly refundedCents: number;
  }[];
  readonly dashboards: Readonly<Record<EventKey, DashboardTotals>>;
  readonly exports: Readonly<Record<EventKey, readonly CsvRow[]>>;
  readonly audit: readonly { readonly actor: string; readonly action: string }[];
  /** Background jobs that ended in an error. */
  readonly failedJobs: readonly string[];
};

/** The parts of the database the seat and ticket rules need, which can be read at any point in the day. */
export type StoredState = Pick<FinalState, "registrations" | "checkouts" | "waitlist" | "emails">;

/** Reads the stored registrations, tickets, checkouts and waitlist directly from the database, not through the app. */
export const readStoredState = Effect.fn("readStoredState")(function* (world: World) {
  const { services } = world;

  const [events, registrations, tickets, checkouts, waitlist] = yield* Effect.all(
    [
      readTable(services, "events"),
      readTable(services, "registrations"),
      readTable(services, "tickets"),
      readTable(services, "checkoutSessions"),
      readTable(services, "waitlistEntries"),
    ],
    { concurrency: "unbounded" },
  );

  const keys = new Map([...world.eventIds].map(([key, id]) => [String(id), key]));

  const sessionNames = new Map(
    events.flatMap(({ checkInSessions }) => checkInSessions.map(({ id, name }) => [id, name])),
  );

  const known = <Row extends { readonly eventId: string }>(rows: readonly Row[]) =>
    rows.flatMap((row) => {
      const event = keys.get(row.eventId);

      return event ? [{ ...row, event }] : [];
    });

  const state: StoredState = {
    registrations: known(registrations).map(({ _id, event, attendeeEmail }) => ({
      id: _id,
      event,
      email: attendeeEmail,
      tickets: tickets
        .filter(({ registrationId }) => registrationId === _id)
        .map(({ accessToken, restriction, checkIns }) => ({
          accessToken,
          restriction: restriction?.kind ?? null,
          checkedInTo: Object.keys(checkIns).map((id) => sessionNames.get(id) ?? id),
        })),
    })),
    checkouts: known(checkouts).map(({ event, stripeSessionId, status, amountCents, detail }) => ({
      event,
      sessionId: stripeSessionId ?? "",
      status,
      amountCents,
      registrationId: detail.kind === "completed" ? detail.registrationId : null,
    })),
    waitlist: known(waitlist).map(({ event, email, _creationTime, notifiedAt }) => ({
      event,
      email,
      joinedAt: _creationTime,
      emailed: notifiedAt !== undefined,
    })),
    emails: world.inbox,
  };

  return state;
});

const stripeState = Schema.Struct({
  checkoutSessions: Schema.Record(
    Schema.String,
    Schema.Struct({
      session: Schema.Struct({
        id: Schema.String,
        payment_status: Schema.String,
        amount_total: Schema.Finite,
        payment_intent: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    }),
  ),
  refunds: Schema.Record(
    Schema.String,
    Schema.Struct({ payment_intent: Schema.String, amount: Schema.Finite }),
  ),
});

const decodeStripeState = Schema.decodeEffect(Schema.fromJsonString(stripeState));

/** Reads what the Stripe emulator took and gave back, from its own records. */
const readStripe = Effect.fnUntraced(function* (world: World) {
  const text = yield* Effect.promise(() => readFile(world.services.stripeStateFile, "utf8"));

  const { checkoutSessions, refunds } = yield* Effect.orDie(decodeStripeState(text));

  return Object.values(checkoutSessions).map(({ session }) => ({
    sessionId: session.id,
    paidCents: session.payment_status === "paid" ? session.amount_total : 0,
    refundedCents: Object.values(refunds)
      .filter(({ payment_intent }) => payment_intent === session.payment_intent)
      .reduce((total, { amount }) => total + amount, 0),
  }));
});

/** Reads everything the rules need: the database, the Stripe emulator, and what the dashboard and its exports show an organiser. */
export const readFinalState = Effect.fn("readFinalState")(function* (world: World, page: Page) {
  const readEvent = (key: EventKey) =>
    inTab(world, (tab) =>
      Effect.all({
        totals: readDashboard(world, tab, key),
        rows: exportParticipants(world, tab, key),
      }),
    );

  const { fair, dinner, conference } = yield* Effect.all(
    { fair: readEvent("fair"), dinner: readEvent("dinner"), conference: readEvent("conference") },
    { concurrency: "unbounded" },
  );

  const audit = yield* exportAuditLog(world, page);
  const jobs = yield* readFailedJobs(world.services);

  const state: FinalState = {
    ...(yield* readStoredState(world)),
    stripe: yield* readStripe(world),
    dashboards: { fair: fair.totals, dinner: dinner.totals, conference: conference.totals },
    exports: { fair: fair.rows, dinner: dinner.rows, conference: conference.rows },
    audit: audit.map(({ Person: actor = "", Action: action = "" }) => ({ actor, action })),
    failedJobs: jobs,
  };

  return state;
});

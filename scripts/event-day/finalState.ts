/// <reference types="node" />
import { readFile } from "node:fs/promises";
import { Clock, Effect, Schedule, Schema } from "effect";
import type { Page } from "playwright-core";
import type { Doc } from "../../convex/_generated/dataModel.d.ts";
import { api } from "../../convex/_generated/api.js";
import { inTab } from "./browser.ts";
import { openTab } from "./client.ts";
import type { EventKey } from "./cast.ts";
import { exportAuditLog, exportParticipants, readDashboard } from "./organizer.ts";
import type { CsvRow, DashboardTotals } from "./organizer.ts";
import { readFailedJobs, readTable, reportProblem, takeMoment } from "./world.ts";
import type { StoryError, World } from "./world.ts";

/** A registration as stored, joined to its event and tickets. */
type StoredRegistration = {
  readonly id: string;
  readonly event: EventKey;
  readonly email: string;
  readonly name: string;
  /** Answers by the label of their question. */
  readonly answers: Readonly<Record<string, string>>;
  readonly tickets: readonly {
    readonly id: string;
    readonly accessToken: string;
    readonly restriction: "suspended" | "void" | null;
    /** Names of the sessions this ticket is checked in to; an event without sessions uses its single default one. */
    readonly checkedInTo: readonly string[];
  }[];
};

/** Everything the rules compare with the ledger. */
export type FinalState = {
  readonly readAt: number;
  /** Seats the public event page says are left, or `null` without a limit. */
  readonly seatsLeft: Readonly<Record<EventKey, number | null>>;
  readonly registrations: readonly StoredRegistration[];
  readonly checkouts: readonly {
    readonly event: EventKey;
    readonly sessionId: string;
    readonly status: "pending" | "completed" | "expired" | "refunded";
    readonly amountCents: number;
    /** When an unfinished payment gives its seat back by itself. */
    readonly holdEndsAt: number;
    readonly registrationId: string | null;
  }[];
  readonly waitlist: readonly {
    readonly event: EventKey;
    readonly email: string;
  }[];
  readonly emails: readonly {
    readonly at: number;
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
  readonly audit: readonly {
    readonly actor: string;
    readonly action: string;
    readonly recordId: string;
  }[];
  /** Background jobs that ended in an error. */
  readonly failedJobs: readonly string[];
};

/** The parts of the database the seat and ticket rules need, which can be read at any point in the day. */
export type StoredState = Pick<
  FinalState,
  "readAt" | "seatsLeft" | "registrations" | "checkouts" | "waitlist" | "emails"
>;

type StoredAnswer = Doc<"registrations">["fieldValues"][string]["value"];

/** A stored answer as an organiser would read it. */
export function answerText(value: StoredAnswer): string {
  if (value === null || value === undefined) return "";

  if (value === true) return "TRUE";

  if (value === false) return "FALSE";

  if (value instanceof Object) return "e164" in value ? value.e164 : value.label;

  return value;
}

const readSeatsLeft = Effect.fnUntraced(function* (world: World, eventSlug: string) {
  const client = yield* openTab(world);

  const page = yield* Effect.promise(() =>
    client.query(api.events.queries.getPublic, { eventSlug }),
  );

  return page?.event.spotsRemaining ?? null;
}, Effect.scoped);

/** Reads the stored registrations, tickets, checkouts and waitlist directly from the database, not through the app, and the seats left from the public pages. */
export const readStoredState = Effect.fn("readStoredState")(function* (world: World) {
  const { services } = world;

  const ts = yield* takeMoment(services);

  const [events, registrations, tickets, checkouts, waitlist] = yield* Effect.all(
    [
      readTable(services, "events", ts),
      readTable(services, "registrations", ts),
      readTable(services, "tickets", ts),
      readTable(services, "checkoutSessions", ts),
      readTable(services, "waitlistEntries", ts),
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

  const { fair, dinner, conference, tasting, workshop } = world.events;

  const state: StoredState = {
    readAt: yield* Clock.currentTimeMillis,
    seatsLeft: yield* Effect.all({
      fair: readSeatsLeft(world, fair.slug),
      dinner: readSeatsLeft(world, dinner.slug),
      conference: readSeatsLeft(world, conference.slug),
      tasting: readSeatsLeft(world, tasting.slug),
      workshop: readSeatsLeft(world, workshop.slug),
    }),
    registrations: known(registrations).map(
      ({ _id, event, attendeeEmail, attendeeName, fieldValues }) => ({
        id: _id,
        event,
        email: attendeeEmail,
        name: attendeeName,
        answers: Object.fromEntries(
          Object.values(fieldValues).map(({ labelSnapshot, value }) => [
            labelSnapshot,
            answerText(value),
          ]),
        ),
        tickets: tickets
          .filter(({ registrationId }) => registrationId === _id)
          .map(({ _id: id, accessToken, restriction, checkIns }) => ({
            id,
            accessToken,
            restriction: restriction?.kind ?? null,
            checkedInTo: Object.keys(checkIns).map(
              (session) => sessionNames.get(session) ?? session,
            ),
          })),
      }),
    ),
    checkouts: known(checkouts).map(
      ({ event, stripeSessionId, status, amountCents, expiresAt, detail }) => ({
        event,
        sessionId: stripeSessionId ?? "",
        status,
        amountCents,
        holdEndsAt: expiresAt,
        registrationId: detail.kind === "completed" ? detail.registrationId : null,
      }),
    ),
    waitlist: known(waitlist).map(({ event, email }) => ({ event, email })),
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
export const readStripe = Effect.fnUntraced(function* (world: World) {
  /** The emulator writes the whole file for every change, so a read can find it half written. */
  const { checkoutSessions, refunds } = yield* Effect.promise(() =>
    readFile(world.services.stripeStateFile, "utf8"),
  ).pipe(
    Effect.flatMap(decodeStripeState),
    Effect.retry({ schedule: Schedule.spaced("50 millis"), times: 20 }),
    Effect.orDie,
  );

  return Object.values(checkoutSessions).map(({ session }) => ({
    sessionId: session.id,
    paidCents: session.payment_status === "paid" ? session.amount_total : 0,
    refundedCents: Object.values(refunds)
      .filter(({ payment_intent }) => payment_intent === session.payment_intent)
      .reduce((total, { amount }) => total + amount, 0),
  }));
});

/** Leaves out payments for an event that one scene created, because that scene checks them, unless it wrote them down for the day. */
const readDayPayments = Effect.fnUntraced(function* (world: World) {
  const mainEvents = new Set<string>(world.eventIds.values());
  const recorded = new Set(world.ledger.payments.map(({ sessionId }) => sessionId));

  const elsewhere = new Set(
    (yield* readTable(world.services, "checkoutSessions"))
      .filter(({ eventId }) => !mainEvents.has(eventId))
      .map(({ stripeSessionId }) => stripeSessionId),
  );

  return (yield* readStripe(world)).filter(
    ({ sessionId }) => recorded.has(sessionId) || !elsewhere.has(sessionId),
  );
});

const UNREAD_TOTALS: DashboardTotals = {
  registrations: Number.NaN,
  checkedIn: Number.NaN,
  revenueCents: null,
};

/** Reads everything the rules need: the database, the Stripe emulator, and what the dashboard and its exports show an organiser. A page that can't be read is reported and counts as empty, so that the rest is still checked. */
export const readFinalState = Effect.fn("readFinalState")(function* (world: World, page: Page) {
  const orElse =
    <A>(empty: A) =>
    <R>(read: Effect.Effect<A, StoryError, R>) =>
      Effect.catchTag(read, "StoryError", ({ message }) =>
        Effect.as(reportProblem(world, message), empty),
      );

  const readEvent = (key: EventKey) =>
    inTab(world, (tab) =>
      Effect.all({
        totals: orElse(UNREAD_TOTALS)(readDashboard(world, tab, key)),
        rows: orElse<readonly CsvRow[]>([])(exportParticipants(world, tab, key)),
      }),
    );

  const { fair, dinner, conference, tasting, workshop } = yield* Effect.all(
    {
      fair: readEvent("fair"),
      dinner: readEvent("dinner"),
      conference: readEvent("conference"),
      tasting: readEvent("tasting"),
      workshop: readEvent("workshop"),
    },
    { concurrency: "unbounded" },
  );

  const audit = yield* orElse<readonly CsvRow[]>([])(exportAuditLog(world, page));
  const jobs = yield* readFailedJobs(world.services);

  const state: FinalState = {
    ...(yield* readStoredState(world)),
    stripe: yield* readDayPayments(world),
    dashboards: {
      fair: fair.totals,
      dinner: dinner.totals,
      conference: conference.totals,
      tasting: tasting.totals,
      workshop: workshop.totals,
    },
    exports: {
      fair: fair.rows,
      dinner: dinner.rows,
      conference: conference.rows,
      tasting: tasting.rows,
      workshop: workshop.rows,
    },
    audit: audit.map(({ Person: actor = "", Action: action = "", "Record ID": recordId = "" }) => ({
      actor,
      action,
      recordId,
    })),
    failedJobs: jobs,
  };

  return state;
});

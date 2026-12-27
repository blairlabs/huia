/// <reference types="node" />
import { Clock, Data, Effect, Schema } from "effect";
import type { Scope } from "effect";
import { HttpBody, HttpClient } from "effect/http";
import type { Browser, Page } from "playwright-core";
import type { Doc, Id, TableNames } from "../../convex/_generated/dataModel.d.ts";
import type { Broken, Refused } from "./client.ts";
import type { EventKey, EventPlan, Person, Sizes } from "./cast.ts";
import { note } from "./ledger.ts";
import type { HeldTicket, Ledger } from "./ledger.ts";
import type { Violation } from "./rules.ts";
import type { EventDayServices, StaffAccount } from "./services.ts";

/** Failure returned when the story itself cannot go on, such as a page that never shows an expected button. */
export class StoryError extends Data.TaggedError("StoryError")<{
  readonly operation: string;
  readonly reason: "TimedOut" | "Unexpected";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** An email captured by the app instead of being sent, with only the address of its recipient. */
export type Email = {
  /** When the app captured it, in Unix milliseconds. */
  readonly at: number;
  readonly to: string;
  readonly subject: string;
  readonly html: string;
};

/** Everything a scene can use. */
export type World = {
  readonly seed: string;
  readonly sizes: Sizes;
  readonly services: EventDayServices;
  readonly browser: Browser;
  readonly ledger: Ledger;
  readonly events: Record<EventKey, EventPlan>;
  /** Filled in once the organiser has created the events. */
  readonly eventIds: Map<EventKey, Id<"events">>;
  readonly people: readonly Person[];
  /** Every email captured so far, oldest first, kept up to date by `followInbox`. */
  readonly inbox: Email[];
  /** Takes the next solved "I'm not a robot" check. */
  readonly nextSpamCheck: Effect.Effect<string, Refused | Broken>;
  /** The organiser's signed-in dashboard, used by one scene at a time. */
  readonly dashboard: Page;
  readonly staff: readonly StaffAccount[];
  /** Directory for this run's own files, deleted with its services. */
  readonly directory: string;
  /** People still on the payment page after the rush, who will not pay. */
  readonly lingering: Lingering[];
  /** QR codes saved early in the day to be tried at the door later. */
  readonly savedQrs: Map<"deleted" | "expired", SavedQr>;
  /** Verification codes people asked for early in the day and use only after they expire. */
  readonly savedCodes: SavedCode[];
  /** Rules found broken so far, in the order they broke. */
  readonly violations: Violation[];
};

/** Someone who has left the payment page open, and the payment that holds a seat for them. */
export type Lingering = {
  readonly person: Person;
  readonly sessionId: string;
  /** What their tab remembers to recognise its own unfinished payment. */
  readonly submissionKey: string;
};

/** A verification code someone was sent and has not used yet. */
export type SavedCode = {
  readonly person: Person;
  readonly verification: Verification;
  readonly askedAt: number;
};

/** What the form sends to prove that someone reads the email address they typed. */
export type Verification = {
  readonly verificationCode: string;
  readonly verificationRequest: string;
};

/** A QR code someone saved as a screenshot. */
export type SavedQr = {
  readonly ticket: HeldTicket;
  readonly payload: string;
  readonly savedAt: number;
};

const tablePage = Schema.Struct({
  status: Schema.Literal("success"),
  value: Schema.Struct({
    page: Schema.Array(Schema.Unknown),
    isDone: Schema.Boolean,
    continueCursor: Schema.String,
  }),
});

const decodeTablePage = Schema.decodeUnknownEffect(tablePage);

type TablePage = typeof tablePage.Type.value;

const PAGE_SIZE = 200;

/** Reads one page of a table with the backend's admin key, the way `convex data` does. */
const readTablePage = Effect.fnUntraced(function* (
  services: EventDayServices,
  table: string,
  order: "asc" | "desc",
  cursor: string | null,
  ts?: string,
) {
  const path = ts === undefined ? "query" : "query_at_ts";

  const response = yield* HttpClient.post(`${services.convexUrl}/api/${path}`, {
    headers: { Authorization: `Convex ${services.adminKey}` },
    body: HttpBody.jsonUnsafe({
      path: "_system/cli/tableData",
      format: "json",
      args: [{ table, order, paginationOpts: { numItems: PAGE_SIZE, cursor } }],
      ts,
    }),
  });

  return (yield* decodeTablePage(yield* response.json)).value;
}, Effect.orDie);

const readMoment = Schema.decodeUnknownEffect(Schema.Struct({ ts: Schema.String }));

/** Takes a moment in the database's history. Tables read at one moment agree with each other, whatever is written meanwhile. */
export const takeMoment = Effect.fn("takeMoment")(function* (services: EventDayServices) {
  const response = yield* HttpClient.post(`${services.convexUrl}/api/query_ts`);

  return (yield* readMoment(yield* response.json)).ts;
}, Effect.orDie);

const readRows = Effect.fnUntraced(function* (
  services: EventDayServices,
  table: string,
  ts?: string,
) {
  const rows: unknown[] = [];
  let cursor: string | null = null;

  while (true) {
    const page: TablePage = yield* readTablePage(services, table, "asc", cursor, ts);

    rows.push(...page.page);

    if (page.isDone) return rows;

    cursor = page.continueCursor;
  }
});

/**
 * Reads a whole table directly from the database, as it was at `ts` when given.
 *
 * This is one of the few places the simulation goes around the app's own client: it uses the backend's admin key to read final state and people's email, and never writes.
 */
export const readTable = Effect.fn("readTable")(function* <Table extends TableNames>(
  services: EventDayServices,
  table: Table,
  ts?: string,
) {
  const rows = yield* readRows(services, table, ts);

  // SAFETY: Convex validated every stored document against this table's schema when it was written.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The CLI's table query is untyped; only the schema knows the row's type.
  return rows as Doc<Table>[];
});

const scheduledJob = Schema.Struct({
  name: Schema.String,
  state: Schema.Struct({ kind: Schema.String, error: Schema.optional(Schema.String) }),
});

const decodeScheduledJobs = Schema.decodeUnknownEffect(Schema.Array(scheduledJob));

/** Reads which background jobs ended in an error, and why. */
export const readFailedJobs = Effect.fn("readFailedJobs")(function* (services: EventDayServices) {
  const rows = yield* readRows(services, "_scheduled_functions");
  const jobs = yield* decodeScheduledJobs(rows);

  return jobs.flatMap(({ name, state: { kind, error } }) =>
    kind === "failed" ? [`${name}: ${error ?? "no reason given"}`] : [],
  );
}, Effect.orDie);

const capturedEmails = Schema.Array(
  Schema.Struct({
    _id: Schema.String,
    _creationTime: Schema.Finite,
    to: Schema.String,
    subject: Schema.String,
    html: Schema.String,
  }),
);

const decodeCapturedEmails = Schema.decodeUnknownEffect(capturedEmails);

/** Reads the address from `Name <address>`, or returns a bare address unchanged. */
const addressIn = (to: string) => /<([^>]+)>$/.exec(to)?.[1] ?? to;

/** Keeps `world.inbox` up to date until the scope closes, by reading new rows of the table where the app captures email. */
export const followInbox = Effect.fn("followInbox")(function* (world: World) {
  const seen = new Set<string>();

  const readNew = Effect.gen(function* () {
    const fresh: Email[] = [];
    let cursor: string | null = null;

    while (true) {
      const page: TablePage = yield* readTablePage(world.services, "devOutbox", "desc", cursor);
      const emails = yield* Effect.orDie(decodeCapturedEmails(page.page));
      const unread = emails.filter(({ _id }) => !seen.has(_id));

      for (const { _id, _creationTime: at, to, subject, html } of unread) {
        seen.add(_id);
        fresh.push({ at, to: addressIn(to), subject, html });
      }

      if (page.isDone || unread.length < emails.length) break;

      cursor = page.continueCursor;
    }

    world.inbox.push(...fresh.toReversed());
  });

  yield* readNew.pipe(
    Effect.andThen(Effect.sleep("250 millis")),
    Effect.forever,
    Effect.forkScoped,
  );
});

/**
 * Waits until `find` returns something, checking often, and fails the story with `what` when it takes longer than `timeoutMs`.
 *
 * @returns What `find` returned, or fails with `StoryError` when time runs out.
 */
export const waitFor = Effect.fn("waitFor")(function* <A>(
  what: string,
  find: () => A | undefined,
  timeoutMs = 30_000,
) {
  const deadline = (yield* Clock.currentTimeMillis) + timeoutMs;

  while (true) {
    const found = find();

    if (found !== undefined) return found;

    if ((yield* Clock.currentTimeMillis) > deadline) {
      return yield* new StoryError({
        operation: "waitFor",
        reason: "TimedOut",
        message: `${what} did not happen within ${timeoutMs / 1000} seconds.`,
      });
    }

    yield* Effect.sleep("50 millis");
  }
});

/** Records something that must never happen, such as a page error. */
export function reportProblem(world: World, problem: string): Effect.Effect<void> {
  return Effect.suspend(() => {
    world.ledger.problems.push(problem);

    return note(world.ledger, `PROBLEM: ${problem}`);
  });
}

/** One part of the day's story. Add a scenario by writing one of these and putting it in `STORY`. */
export type Scene = {
  readonly name: string;
  readonly run: (
    world: World,
  ) => Effect.Effect<void, StoryError, HttpClient.HttpClient | Scope.Scope>;
};

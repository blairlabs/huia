import { Clock, Effect } from "effect";
import type { EventKey, Person } from "./cast.ts";
import type { Broken, Refused } from "./client.ts";
import { readStoredState } from "./finalState.ts";
import type { StoredState } from "./finalState.ts";
import { heldTickets, note, queuedFor } from "./ledger.ts";
import type { HeldTicket } from "./ledger.ts";
import { randomFor } from "./random.ts";
import { brokenRules } from "./rules.ts";
import type { Rule } from "./rules.ts";
import { comeBack } from "./crowd.ts";
import { spotOpenedSubject } from "./visitor.ts";
import { reportProblem, waitFor } from "./world.ts";
import type { StoryError, World } from "./world.ts";

/** Checks `rules` against the database at a quiet moment, so that a later step can't hide what went wrong. */
export const checkNow = Effect.fn("checkNow")(function* (
  world: World,
  moment: string,
  rules: readonly Rule<StoredState>[],
) {
  const state = yield* readStoredState(world);
  const broken = brokenRules(rules, { ledger: world.ledger, events: world.events, state });

  world.violations.push(
    ...broken.map(({ rule, found }) => ({ rule, found: `${moment}: ${found}` })),
  );
  yield* note(world.ledger, `Checked ${moment}: ${broken.length} broken rules`);
});

const reportStep =
  (world: World) =>
  ({ operation, message }: StoryError | Refused | Broken) =>
    reportProblem(world, `"${operation}" should have worked: ${message}`);

/** Records a step that should have worked and didn't, and lets the day go on, so that one failure can't hide the next. */
export const carryOn =
  (world: World) =>
  <R>(
    step: Effect.Effect<unknown, StoryError | Refused | Broken, R>,
  ): Effect.Effect<void, never, R> =>
    Effect.asVoid(step).pipe(
      Effect.catchTags({
        StoryError: reportStep(world),
        Refused: reportStep(world),
        Broken: reportStep(world),
      }),
    );

/** People waiting at `event` whom the next freed seat should email, judged by the emails they have already had. */
export function queuedNow(world: World, event: EventKey): string[] {
  const subject = spotOpenedSubject(world.events[event].name);

  return queuedFor(
    world.ledger,
    event,
    world.inbox.filter((email) => email.subject === subject),
  );
}

/**
 * Frees seats at a full event with `free`, gives the app time to tell the people waiting, and lets up to `returning` of those who were told come back.
 *
 * Whether everyone was told is for the rules to judge, so nobody being told is not a failure here.
 */
export const openSeats = Effect.fn("openSeats")(function* <R>(
  world: World,
  event: EventKey,
  how: string,
  free: Effect.Effect<void, never, R>,
  returning: number,
  people: readonly Person[] = world.people,
) {
  const waiting = queuedNow(world, event);
  const at = yield* Clock.currentTimeMillis;
  const subject = spotOpenedSubject(world.events[event].name);

  const told = () =>
    new Set(
      world.inbox.flatMap((email) =>
        email.subject === subject && email.at >= at ? [email.to] : [],
      ),
    );

  world.ledger.openings.push({ event, at, how, waiting });
  yield* free;
  yield* waitFor(
    "Offers to everyone waiting",
    () => (waiting.every((email) => told().has(email)) ? true : undefined),
    15_000,
  ).pipe(Effect.ignore);

  const comingBack = randomFor(world.seed, `returning ${how}`)
    .shuffle(people.filter((person) => person.event === event && told().has(person.email)))
    .slice(0, returning);

  yield* Effect.forEach(comingBack, (person: Person) => comeBack(world, person), {
    concurrency: "unbounded",
    discard: true,
  });
});

/** People who hold a ticket and are not one of the browser visitors, in an order the seed decides. */
export function shuffledHolders(world: World, event: EventKey, purpose: string): HeldTicket[] {
  const holders = heldTickets(world.ledger, event)
    .filter(({ email }) => !email.includes(".browser@"))
    .toSorted((a, b) => a.email.localeCompare(b.email));

  return randomFor(world.seed, purpose).shuffle(holders);
}

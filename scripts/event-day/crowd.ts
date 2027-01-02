import { Effect } from "effect";
import type { Person } from "./cast.ts";
import type { Broken, Refused } from "./client.ts";
import { correctAtPayment } from "./correctedPayments.ts";
import { causeOf, heldTickets, note } from "./ledger.ts";
import { onPhone, visitFreeEvent, visitPaidEvent } from "./visitor.ts";
import { reportProblem } from "./world.ts";
import type { StoryError, World } from "./world.ts";

/** One go at the event's form, from the first look at the page to how it ended. */
function visitOnce(world: World, person: Person) {
  return world.events[person.event].priceCents > 0
    ? visitPaidEvent(world, person, correctAtPayment)
    : visitFreeEvent(world, person);
}

/** Someone with a ticket for the fair registers for the conference straight away, with the same email address. */
const goOnToConference = Effect.fnUntraced(function* (world: World, person: Person) {
  const next: Person = {
    ...person,
    id: `${person.id}-conference`,
    event: "conference",
    habit: "none",
  };

  const outcome = yield* visitOnce(world, next);

  world.ledger.outcomes.set(next.id, { event: "conference", outcome });

  if (outcome !== "registered") {
    yield* reportProblem(
      world,
      `${person.email} registered for a second event and ended as: ${outcome}`,
    );
  }

  world.ledger.reached.add("one person signed up for two events in a row");
});

/** Runs one person's whole visit and records how it ended. A failure stops them, not the crowd. */
export const visit = Effect.fn("visit")(function* (world: World, person: Person) {
  yield* Effect.sleep(person.arrivesAfterMs);

  const story = Effect.gen(function* () {
    const outcome = yield* visitOnce(world, person).pipe(
      /** Someone just gave a seat back, and the page tells them to register after all. */
      Effect.catchTag("Refused", (refusal) =>
        causeOf(refusal.message) === "a spot opened meanwhile"
          ? visitOnce(world, { ...person, habit: "none" })
          : Effect.fail(refusal),
      ),
    );

    /** They forget they have registered and try again on their phone, on a train where the signal keeps dropping. */
    if (person.habit === "registers-twice" && outcome === "registered") {
      yield* visitOnce(world, {
        ...onPhone(world, person),
        typesEmailAs: person.email.toUpperCase(),
        habit: "loses-connection",
      });
    }

    if (
      person.habit === "registers-for-two" &&
      person.event === "fair" &&
      outcome === "registered"
    ) {
      yield* goOnToConference(world, person);
    }

    return outcome;
  });

  const stopVisit = ({ message }: Refused | Broken | StoryError) =>
    Effect.as(reportProblem(world, `${person.id}: ${message}`), "stopped by an error" as const);

  const outcome = yield* story.pipe(
    Effect.catchTags({ Refused: stopVisit, Broken: stopVisit, StoryError: stopVisit }),
  );

  world.ledger.outcomes.set(person.id, { event: person.event, outcome });
  yield* note(
    world.ledger,
    `${person.id} (${person.event === "dinner" ? person.payment : person.habit}): ${outcome}`,
  );
});

/** Runs the visit of someone from the waitlist who opens the "a spot has opened" email on their phone. */
export const comeBack = Effect.fn("comeBack")(function* (world: World, person: Person) {
  yield* visit(world, {
    ...onPhone(world, person),
    habit: "none",
    payment: "pays",
    arrivesAfterMs: person.comesBackAfterMs,
  });

  if (
    person.event !== "tasting" &&
    heldTickets(world.ledger, person.event).some(({ email }) => email === person.email)
  ) {
    world.ledger.reached.add(
      person.event === "dinner"
        ? "someone took a freed spot at the dinner"
        : "someone took a freed spot at the fair",
    );
  }
});

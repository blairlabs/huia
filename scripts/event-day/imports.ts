import { Effect } from "effect";
import { inTab } from "./browser.ts";
import { UNUSUAL_NAMES, planGuest } from "./cast.ts";
import type { EventKey, Person } from "./cast.ts";
import { heldTickets, waitingFor } from "./ledger.ts";
import { csvOf, importParticipants } from "./organizer.ts";
import type { RuleInfo } from "./rules.ts";
import { ticketFromEmail, visit } from "./visitor.ts";
import { reportProblem } from "./world.ts";
import type { World } from "./world.ts";

/** Whether an email address belongs to someone the organiser imported. Only a few of them come to the doors. */
export const isImported = (email: string) => email.startsWith("conference.listed");

const listedPerson = (world: World, index: number): Person => {
  const guest = planGuest(world.seed, "conference", `Listed${index}`);

  return { ...guest, name: UNUSUAL_NAMES[index % (UNUSUAL_NAMES.length * 2)] ?? guest.name };
};

/** The question everyone at the fair has to answer. The list says nothing about their other question, so nobody's answer to that may change. */
const REQUIRED_QUESTION = "Dietary requirements";

const importList = (world: World, event: EventKey, people: readonly (readonly string[])[]) =>
  inTab(world, (tab) =>
    importParticipants(
      world,
      tab,
      event,
      csvOf([["Name", "Email", REQUIRED_QUESTION], ...people]),
      {
        sendsEmail: true,
      },
    ),
  );

const LOST_IMPORT: RuleInfo = {
  name: "Everyone the organiser imports gets their ticket by email",
  severity: "critical",
  experience: "Someone the organiser added never hears about it and has no ticket at the door.",
};

/** The organiser imports a list for the conference while the crowd registers. The last person on the list is filling in the form themselves at that moment, and others need a code while the emails go out. */
export const importDuringRush = Effect.fn("importDuringRush")(function* (world: World) {
  const people = Array.from({ length: world.sizes.importedPeople }, (_, index) =>
    listedPerson(world, index),
  );

  const alsoAtForm = people.at(-1);

  const importAll = Effect.gen(function* () {
    const { summary, refused } = yield* importList(
      world,
      "conference",
      people.map(({ name, email }) => [name, email, ""]),
    );

    if (!summary.includes(`${people.length} imported`)) {
      yield* reportProblem(
        world,
        `The organiser imported ${people.length} people and was told: "${summary}" ${refused.slice(0, 3).join("; ")}`,
      );
    }
  });

  yield* Effect.all(
    [
      importAll,
      alsoAtForm ? Effect.delay(visit(world, alsoAtForm), "1 second") : Effect.void,
      ...["Mere", "Nikau", "Oti"].map((name, index) =>
        Effect.delay(visit(world, planGuest(world.seed, "conference", name)), 1_000 * (index + 2)),
      ),
    ],
    { concurrency: "unbounded", discard: true },
  );

  const missed = yield* Effect.filter(
    people,
    Effect.fnUntraced(function* (person) {
      const accessToken = yield* ticketFromEmail(world, person).pipe(
        Effect.orElseSucceed(() => null),
      );

      if (accessToken === null) return true;

      if (!world.ledger.tickets.some((ticket) => ticket.accessToken === accessToken)) {
        const { event, email, name } = person;

        world.ledger.tickets.push({
          event,
          email,
          name,
          answers: {},
          accessToken,
          paidCents: null,
        });
      }

      return false;
    }),
    { concurrency: "unbounded" },
  );

  if (missed.length > 0) {
    world.violations.push({
      rule: LOST_IMPORT,
      found: `${missed.length} of ${people.length} imported people had no ticket email 30 seconds after the import finished, such as ${missed[0]?.email ?? ""}`,
    });
  }

  world.ledger.reached.add("the organiser imported a list during the rush");
});

/** The organiser tries to get two people from the waitlist into the full fair with an import. They must be told that it is full. */
export const importIntoFullFair = Effect.fn("importIntoFullFair")(function* (world: World) {
  const guest = planGuest(world.seed, "fair", "Waiting");

  const people = waitingFor(world.ledger, "fair")
    .slice(0, 2)
    .map((email) => [guest.name, email, "None"]);

  const [holder] = heldTickets(world.ledger, "fair");

  if (!holder || people.length === 0) return;

  const { refused } = yield* importList(world, "fair", [
    ...people,
    [holder.name, holder.email, holder.answers[REQUIRED_QUESTION] ?? ""],
  ]);

  const isClear =
    refused.length === people.length && refused.every((row) => row.includes("Event is full"));

  if (!isClear) {
    yield* reportProblem(
      world,
      `The organiser imported ${people.length} people from the waitlist into the full fair and was told: ${refused.join("; ") || "nothing"}`,
    );
  }
});

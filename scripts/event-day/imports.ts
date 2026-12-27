import { Effect } from "effect";
import { inTab } from "./browser.ts";
import { UNUSUAL_NAMES, planGuest } from "./cast.ts";
import type { EventKey, Person } from "./cast.ts";
import { heldTickets, note, waitingFor } from "./ledger.ts";
import {
  csvOf,
  downloadParticipants,
  exportParticipants,
  importParticipants,
  readImportLimit,
} from "./organizer.ts";
import type { CsvRow } from "./organizer.ts";
import type { RuleInfo } from "./rules.ts";
import { showText } from "./typedText.ts";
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

/** The longest list the import takes when it has registration IDs. */
const MOST_ROWS_AT_ONCE = 500;

const UNCHANGED: RuleInfo = {
  name: "Importing an export that nobody changed changes nobody",
  severity: "major",
  experience:
    "The organiser exports everyone, fixes one row and imports the file, and other people's details change too.",
};

/** The columns that differ between two exports of the same person. */
const changedColumns = (before: CsvRow, after: CsvRow) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (column) => before[column] !== after[column],
  );

/** The organiser exports everyone at an event and imports the very same file. A long list is split up as the page asks. */
export const importOwnExport = Effect.fn("importOwnExport")(function* (
  world: World,
  event: EventKey,
) {
  const { file, rows } = yield* inTab(world, (tab) => downloadParticipants(world, tab, event));
  const [header = "", ...lines] = file.split("\r\n").filter((line) => line !== "");

  if (lines.length !== rows.length) {
    return yield* reportProblem(
      world,
      `The export of the ${event} has a line that is not a person`,
    );
  }

  const parts: string[] = [];

  if (rows.length > MOST_ROWS_AT_ONCE) {
    const limit = yield* inTab(world, (tab) => readImportLimit(world, tab, event, file));

    for (let from = 0; from < lines.length; from += limit) {
      parts.push([header, ...lines.slice(from, from + limit)].join("\r\n"));
    }

    yield* note(
      world.ledger,
      `The export of the ${event} was over the limit of ${limit} rows, so it was split up`,
    );
  } else {
    parts.push(file);
  }

  for (const part of parts) {
    const { summary, refused } = yield* inTab(world, (tab) =>
      importParticipants(world, tab, event, part, { sendsEmail: false }),
    );

    if (refused.length > 0) {
      world.violations.push({
        rule: UNCHANGED,
        found: `The import of the ${event}'s own export said "${summary}" and refused ${refused.length} people, such as: ${refused[0] ?? ""}`,
      });
    }
  }

  const after = new Map(
    (yield* inTab(world, (tab) => exportParticipants(world, tab, event))).map((row) => [
      row["Registration ID"],
      row,
    ]),
  );

  const changes = rows.flatMap((row) => {
    const now = after.get(row["Registration ID"]);

    if (!now) return [`${row.Email ?? ""} is gone`];

    const columns = changedColumns(row, now);

    const index = world.ledger.tickets.findIndex(
      (ticket) => ticket.event === event && ticket.email === row.Email,
    );

    const ticket = world.ledger.tickets[index];

    /** The rest of the day goes by what is stored now, so that a change is reported only here. */
    if (ticket && columns.length > 0) {
      const answers = Object.fromEntries(columns.map((column) => [column, now[column] ?? ""]));

      world.ledger.tickets[index] = { ...ticket, answers: { ...ticket.answers, ...answers } };
    }

    return columns.map(
      (column) =>
        `${row.Email ?? ""}'s "${column}" was ${showText(row[column] ?? "")} and is ${showText(now[column] ?? "")}`,
    );
  });

  if (changes.length > 0 || after.size !== rows.length) {
    world.violations.push({
      rule: UNCHANGED,
      found: `Of ${rows.length} people at the ${event}, ${after.size} are left with ${changes.length} changes, such as: ${changes[0] ?? "someone new"}`,
    });
  }

  world.ledger.reached.add("the organiser imported their own export");
});

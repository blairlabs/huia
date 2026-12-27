import { causeOf } from "./ledger.ts";
import type { Ledger } from "./ledger.ts";
import { SEVERITIES } from "./rules.ts";
import type { Violation } from "./rules.ts";
import type { World } from "./world.ts";

function table(rows: readonly (readonly string[])[]): string[] {
  const widths = rows.reduce<number[]>(
    (widest, row) => row.map((cell, index) => Math.max(widest[index] ?? 0, cell.length)),
    [],
  );

  return rows.map((row) =>
    `  ${row.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join("  ")}`.trimEnd(),
  );
}

function tally(values: readonly string[]): string[][] {
  const counts = new Map<string, number>();

  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);

  return [...counts].toSorted(([, a], [, b]) => b - a).map(([value, count]) => [`${count}`, value]);
}

const seconds = (ms: number | undefined) => `${((ms ?? 0) / 1000).toFixed(2)} s`;

function timingRows({ timings }: Ledger): string[][] {
  return [...timings].map(([step, runs]) => {
    const sorted = runs.toSorted((a, b) => a - b);

    return [
      step,
      `${runs.length}`,
      seconds(sorted[Math.floor((sorted.length - 1) / 2)]),
      seconds(sorted[Math.floor((sorted.length - 1) * 0.95)]),
      seconds(sorted.at(-1)),
    ];
  });
}

/** What became of the people a limit turned away, by event and by the first reason they were given. */
function toldToWaitRows({ ledger, events }: Pick<World, "ledger" | "events">): string[][] {
  const reasons = Map.groupBy(
    ledger.toldToWait,
    ({ event, message }) => `${events[event].name}: ${causeOf(message) ?? message}`,
  );

  return [...reasons].map(([reason, told]) => {
    const ends = Map.groupBy(told, ({ event, email }) => {
      if (ledger.tickets.some((ticket) => ticket.event === event && ticket.email === email)) {
        return "ticket";
      }

      return ledger.waitlisted.some((entry) => entry.event === event && entry.email === email)
        ? "waitlist"
        : "neither";
    });

    const share = (end: "ticket" | "waitlist" | "neither") => {
      const count = ends.get(end)?.length ?? 0;

      return `${count} (${Math.round((100 * count) / told.length)}%)`;
    };

    return [reason, `${told.length}`, share("ticket"), share("waitlist"), share("neither")];
  });
}

/** Writes the day up for a person to read: who came, how it went for them, how long steps took and why people were refused. */
export function summarize({ ledger, events }: World): string {
  const outcomes = [...ledger.outcomes.values()];

  return [
    `People: ${outcomes.length}`,
    ...Object.values(events).flatMap(({ key, name, capacity }) =>
      ["", `${name} (${capacity === null ? "no limit" : `${capacity} seats`})`].concat(
        table(tally(outcomes.flatMap(({ event, outcome }) => (event === key ? [outcome] : [])))),
      ),
    ),
    "",
    "Scans at the door",
    ...table(tally(ledger.scans.map(({ result }) => result.kind))),
    "",
    "Refusals by reason",
    ...table(
      tally(ledger.refusals.map(({ cause, message }) => cause ?? `unexplained: ${message}`)),
    ),
    "",
    "People told to wait before they could get a code, and what they had in the end",
    ...table([
      ["First reason", "People", "A ticket", "A waitlist place", "Neither"],
      ...toldToWaitRows({ ledger, events }),
    ]),
    "",
    "Limits this run stepped around, which real people could meet",
    ...table([...ledger.workarounds].map(([how, count]) => [`${count}`, how])),
    "",
    "How long each step took",
    ...table([["Step", "Runs", "Typical", "95%", "Slowest"], ...timingRows(ledger)]),
  ].join("\n");
}

/** Leaves out who, when and how many, so that the same finding about two people reads the same. */
const withoutDetails = (found: string) =>
  found
    .replace(/^(?:after [^:]+|\d+ s in): /, "")
    .replaceAll(/[\w.+-]+@[\w.-]+/g, "someone")
    .replace(/ is ".*" instead of ".*"$/s, " is wrong")
    .replaceAll(/"[^"]*"/g, (quoted) => (quoted.length > 80 ? "text" : quoted))
    .replaceAll(/[\w-]*\d[\w-]*/g, "#");

/** Lists every broken rule once, the most harmful first, with what it means for people and one example of each kind of finding. `isFull` lists every finding. */
export function describeViolations(violations: readonly Violation[], isFull: boolean): string {
  const rules = [...new Set(violations.map(({ rule }) => rule))].toSorted(
    (a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity),
  );

  return rules
    .map((rule, index) => {
      const found = [
        ...new Set(violations.flatMap((one) => (one.rule === rule ? [one.found] : []))),
      ];

      const kinds = Map.groupBy(found, isFull ? (text) => text : withoutDetails);

      const examples = [...kinds.values()].map(
        ([example = "", ...others]) =>
          `   - ${example}${others.length > 0 ? ` (and ${others.length} more like it)` : ""}`,
      );

      return [
        `${index + 1}. [${rule.severity}] ${rule.name}`,
        `   ${rule.experience}`,
        ...examples,
      ].join("\n");
    })
    .join("\n");
}

import type { Ledger } from "./ledger.ts";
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
    "How long each step took",
    ...table([["Step", "Runs", "Typical", "95%", "Slowest"], ...timingRows(ledger)]),
    ...(ledger.waitlisted.some(({ event }) => event === "fair")
      ? []
      : [
          "",
          "Not covered: nobody joined the fair's waitlist, so no freed spot was offered. Try more people or fewer seats.",
        ]),
  ].join("\n");
}

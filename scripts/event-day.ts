/// <reference types="node" />
import { randomBytes } from "node:crypto";
import { Cause, Clock, Console, Data, Effect, Exit, FileSystem, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { FetchHttpClient } from "effect/http";
import { launchBrowser, openBrowserPage } from "./event-day/browser.ts";
import { PROFILES, planEvents, planPeople } from "./event-day/cast.ts";
import type { Sizes } from "./event-day/cast.ts";
import { CAN_USE_SEPARATE_ADDRESSES, solveSpamChecksAhead } from "./event-day/client.ts";
import { readFinalState } from "./event-day/finalState.ts";
import { newLedger, note } from "./event-day/ledger.ts";
import type { Ledger } from "./event-day/ledger.ts";
import { FINAL_RULES, brokenRules } from "./event-day/rules.ts";
import type { Violation } from "./event-day/rules.ts";
import { startServices } from "./event-day/services.ts";
import type { StaffAccount } from "./event-day/services.ts";
import { STORY } from "./event-day/story.ts";
import { summarize } from "./event-day/summary.ts";
import { StoryError, followInbox } from "./event-day/world.ts";
import type { World } from "./event-day/world.ts";
import { exitWith, runCommandLine, runScript } from "./lib/cli.ts";

const TIMELINE_LINES = 25;
const VIOLATION_LINES = 20;

/** Failure returned when the day ended with a broken rule or could not be finished. */
class EventDayFailed extends Data.TaggedError("EventDayFailed")<{
  readonly operation: "simulate";
  readonly reason: "RuleBroken" | "StoryStopped";
  readonly message: string;
}> {}

const FAILED = { operation: "simulate" } as const;

/** Helpers' names and accounts at the sign-in issuer. */
function planStaff(count: number): StaffAccount[] {
  const names = ["Hana", "Oliver", "Priya", "Tama", "Uma", "Viliami", "Wiremu", "Xanthe"];

  return Array.from({ length: count }, (_, index) => {
    const givenName = `${names[index % names.length] ?? "Helper"}${index < names.length ? "" : index}`;

    return {
      subject: `event-day-helper-${index}`,
      email: `${givenName.toLowerCase()}@helpers.example.org`,
      givenName,
      familyName: "Helper",
    };
  });
}

function describeTimeline({ timeline, startedAt }: Ledger): string {
  return timeline
    .slice(-TIMELINE_LINES)
    .map(({ at, text }) => `  ${((at - startedAt) / 1000).toFixed(1).padStart(6)} s  ${text}`)
    .join("\n");
}

function describeViolations(violations: readonly Violation[]): string {
  const [first, ...others] = violations;

  if (!first) return "";

  const hidden = others.length - VIOLATION_LINES;

  return [
    `First broken rule: ${first.rule}`,
    `  ${first.found}`,
    ...(others.length > 0 ? ["Also broken:"] : []),
    ...others.slice(0, VIOLATION_LINES).map(({ rule, found }) => `  ${rule}: ${found}`),
    ...(hidden > 0 ? [`  and ${hidden} more`] : []),
  ].join("\n");
}

/** Collects the services' output, so a run prints only its own story unless a service fails to start. */
function quietConsole(lines: string[]): Console.Console {
  const write = (...parts: unknown[]) => {
    lines.push(parts.join(" "));
  };

  return { ...console, log: write, error: write, warn: write, info: write };
}

/** A story step explains itself in its message; anything else is a bug in the simulation and needs its stack. */
function describeCause(cause: Cause.Cause<unknown>): string {
  const failure = Cause.squash(cause);

  return failure instanceof StoryError ? failure.message : Cause.pretty(cause);
}

/** Longer than any scene of the large profile takes, so only a stuck one reaches it. */
const SCENE_TIMEOUT = "8 minutes";

const tellStory = Effect.fnUntraced(function* (world: World) {
  for (const { name, run } of STORY) {
    const startedAt = yield* Clock.currentTimeMillis;

    yield* note(world.ledger, name);
    yield* Effect.scoped(run(world)).pipe(
      Effect.timeoutOrElse({
        duration: SCENE_TIMEOUT,
        orElse: () =>
          new StoryError({
            operation: name,
            reason: "TimedOut",
            message: `"${name}" had not finished after ${SCENE_TIMEOUT}.`,
          }),
      }),
    );
    yield* Console.log(
      `✓ ${name} (${Math.round(((yield* Clock.currentTimeMillis) - startedAt) / 1000)} s)`,
    );
  }

  const state = yield* readFinalState(world, world.dashboard);

  world.violations.push(
    ...brokenRules(FINAL_RULES, { ledger: world.ledger, events: world.events, state }),
  );
});

const simulate = Effect.fnUntraced(function* (seed: string, sizes: Sizes, repeat: string) {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* Effect.orDie(fs.makeTempDirectoryScoped({ prefix: "huia-event-day-" }));
  const staff = planStaff(sizes.helpers);
  const serviceLog: string[] = [];

  yield* Console.log("Starting a private copy of Huia…");

  const { services, stopped } = yield* startServices(directory, staff).pipe(
    Effect.provideService(Console.Console, quietConsole(serviceLog)),
    Effect.tapError(() => Console.error(serviceLog.slice(-40).join("\n"))),
  );

  const browser = yield* launchBrowser();
  const ledger = newLedger(yield* Clock.currentTimeMillis);

  const people = planPeople(seed, sizes);

  const spamChecks = yield* solveSpamChecksAhead(services, ledger, people.length);

  const partial = {
    nextSpamCheck: spamChecks.next,
    seed,
    sizes,
    services,
    browser,
    ledger,
    staff,
    directory,
    events: planEvents(sizes),
    eventIds: new Map(),
    people,
    inbox: [],
    savedQrs: new Map(),
    violations: [],
  };

  const dashboard = yield* openBrowserPage(partial, "The organiser's browser", browser);
  const world: World = { ...partial, dashboard };

  if (!CAN_USE_SEPARATE_ADDRESSES) {
    yield* Console.log("This system can't use separate addresses, so everyone shares one network.");
  }

  yield* followInbox(world);

  const finished = yield* tellStory(world).pipe(
    Effect.raceFirst(
      Effect.andThen(
        stopped.pipe(Effect.ignore),
        Effect.die(new Error(`A service stopped early:\n${serviceLog.slice(-20).join("\n")}`)),
      ),
    ),
    Effect.exit,
  );

  if (Exit.isFailure(finished) && Cause.hasInterruptsOnly(finished.cause)) {
    return yield* Effect.interrupt;
  }

  yield* Console.log(`\n${summarize(world)}\n`);

  if (Exit.isSuccess(finished) && world.violations.length === 0) {
    yield* Console.log(`Every rule held. Seed: ${seed}`);

    return;
  }

  const broken = describeViolations([
    ...world.violations,
    ...(Exit.isFailure(finished)
      ? ledger.problems.map((found) => ({ rule: "Nothing broke", found }))
      : []),
  ]);

  return yield* new EventDayFailed({
    ...FAILED,
    reason: Exit.isFailure(finished) ? "StoryStopped" : "RuleBroken",
    message: [
      `The last ${TIMELINE_LINES} moments:`,
      describeTimeline(ledger),
      "",
      ...(Exit.isFailure(finished)
        ? [`The day stopped early: ${describeCause(finished.cause)}`]
        : []),
      broken,
      "",
      `Seed: ${seed}. Repeat the same people and choices with: ${repeat}`,
    ].join("\n"),
  });
}, Effect.scoped);

const size = (name: string, description: string) =>
  Flag.Int(name).pipe(Flag.withDescription(description), Flag.optional);

const eventDay = Command.make(
  "event-day",
  {
    profile: Flag.Literals("profile", ["small", "large"]).pipe(
      Flag.withDescription("Size of the day: small takes about 2 minutes, large about 6."),
      Flag.withDefault("small"),
    ),
    seed: Flag.String("seed").pipe(
      Flag.withDescription("Repeats the people and choices of an earlier run."),
      Flag.optional,
    ),
    people: size("people", "How many people want a ticket to the free fair."),
    seats: size("seats", "How many seats the free fair has."),
    helpers: size("helpers", "How many helpers scan tickets at the door; at least 3."),
  },
  Effect.fnUntraced(function* ({ profile, seed, people, seats, helpers }) {
    const chosen = Option.getOrElse(seed, () => randomBytes(4).toString("hex"));
    const base = PROFILES[profile];

    const sizes: Sizes = {
      ...base,
      fairPeople: Option.getOrElse(people, () => base.fairPeople),
      fairSeats: Option.getOrElse(seats, () => base.fairSeats),
      helpers: Math.max(
        3,
        Option.getOrElse(helpers, () => base.helpers),
      ),
    };

    yield* Console.log(`Event day: ${profile}, seed ${chosen}`);
    yield* simulate(
      chosen,
      sizes,
      `pnpm e2e:event-day --profile ${profile} --seed ${chosen} --people ${sizes.fairPeople} --seats ${sizes.fairSeats} --helpers ${sizes.helpers}`,
    );
  }),
).pipe(
  Command.withDescription(
    "Simulate a whole event against a private local copy of Huia, then check what happened.",
  ),
);

runScript(
  runCommandLine(eventDay).pipe(
    Effect.catchTags({
      EventDayFailed: exitWith(1),
      EventDayServiceError: exitWith(1),
      BrowserError: exitWith(1),
      PortProbeError: exitWith(1),
      PortRangeExhaustedError: exitWith(1),
      PortStateError: exitWith(1),
    }),
    Effect.provide(FetchHttpClient.layer),
  ),
);

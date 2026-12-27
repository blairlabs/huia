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
import { startServices } from "./event-day/services.ts";
import type { StaffAccount } from "./event-day/services.ts";
import { STORY } from "./event-day/story.ts";
import { describeViolations, summarize } from "./event-day/summary.ts";
import { StoryError, followInbox, reportProblem } from "./event-day/world.ts";
import type { World } from "./event-day/world.ts";
import { exitWith, runCommandLine, runScript } from "./lib/cli.ts";

const TIMELINE_LINES = 25;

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

const reportRejection = (ledger: Ledger) => (cause: unknown) => {
  ledger.problems.push(
    `Unhandled rejection: ${cause instanceof Error ? cause.message.slice(0, 300) : "unknown"}`,
  );
};

/** Reports a promise nobody caught, here or in a client library, as a problem of the day instead of letting it end the run before the services stop. */
const watchStrayRejections = (ledger: Ledger) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const report = reportRejection(ledger);

      process.on("unhandledRejection", report);

      return report;
    }),
    (report) => Effect.sync(() => process.off("unhandledRejection", report)),
  );

/** Longer than any scene of the large profile takes, so only a stuck one reaches it. */
const SCENE_TIMEOUT = "20 minutes";

const withDeadline = <A, E, R>(name: string, step: Effect.Effect<A, E, R>) =>
  Effect.timeoutOrElse(step, {
    duration: SCENE_TIMEOUT,
    orElse: () =>
      new StoryError({
        operation: name,
        reason: "TimedOut",
        message: `"${name}" had not finished after ${SCENE_TIMEOUT}.`,
      }),
  });

const tellStory = Effect.fnUntraced(function* (world: World) {
  for (const { name, run } of STORY) {
    const startedAt = yield* Clock.currentTimeMillis;

    yield* note(world.ledger, name);

    /** The rest of the day goes on without this part, unless there is no event to go on with. */
    const finished = yield* withDeadline(name, Effect.scoped(run(world))).pipe(
      Effect.as(true),
      Effect.catchIf(
        () => world.eventIds.size === Object.keys(world.events).length,
        ({ message }) =>
          Effect.as(reportProblem(world, `"${name}" was cut short: ${message}`), false),
      ),
    );

    yield* Console.log(
      `${finished ? "✓" : "✗"} ${name} (${Math.round(((yield* Clock.currentTimeMillis) - startedAt) / 1000)} s)`,
    );
  }

  const state = yield* withDeadline(
    "Reading the final state",
    readFinalState(world, world.dashboard),
  );

  world.violations.push(
    ...brokenRules(FINAL_RULES, { ledger: world.ledger, events: world.events, state }),
  );
});

const simulate = Effect.fnUntraced(function* (
  seed: string,
  sizes: Sizes,
  repeat: string,
  isFull: boolean,
) {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* Effect.orDie(fs.makeTempDirectoryScoped({ prefix: "huia-event-day-" }));
  /** One more helper than work the doors, whose access is taken away during the day. */
  const staff = planStaff(sizes.helpers + 3);
  const serviceLog: string[] = [];

  yield* Console.log("Starting a private copy of Huia…");

  const { services, stopped } = yield* withDeadline(
    "Starting the services",
    startServices(directory, staff),
  ).pipe(
    Effect.provideService(Console.Console, quietConsole(serviceLog)),
    Effect.tapError(() => Console.error(serviceLog.slice(-40).join("\n"))),
  );

  const browser = yield* launchBrowser();
  const ledger = newLedger(yield* Clock.currentTimeMillis);

  yield* watchStrayRejections(ledger);

  const people = yield* planPeople(seed, sizes);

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
    lingering: [],
    savedQrs: new Map(),
    savedCodes: [],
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

  const broken = describeViolations(world.violations, isFull);

  return yield* new EventDayFailed({
    ...FAILED,
    reason: Exit.isFailure(finished) ? "StoryStopped" : "RuleBroken",
    message: [
      `The last ${TIMELINE_LINES} moments:`,
      describeTimeline(ledger),
      "",
      ...(Exit.isFailure(finished)
        ? [`The day stopped early: ${describeCause(finished.cause)}`, ...ledger.problems]
        : []),
      "Broken rules, most harmful first:",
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
      Flag.withDescription("Size of the day: small takes about 5 minutes, large about 25."),
      Flag.withDefault("small"),
    ),
    seed: Flag.String("seed").pipe(
      Flag.withDescription("Repeats the people and choices of an earlier run."),
      Flag.optional,
    ),
    people: size("people", "How many people want a ticket to the free fair."),
    seats: size("seats", "How many seats the free fair has."),
    full: Flag.Boolean("full").pipe(
      Flag.withDescription("List every finding instead of one of each kind."),
      Flag.withDefault(false),
    ),
    helpers: size("helpers", "How many helpers scan tickets at the door; at least 3."),
  },
  Effect.fnUntraced(function* ({ profile, seed, people, seats, helpers, full: isFull }) {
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
      isFull,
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
      StoryError: exitWith(1),
    }),
    Effect.provide(FetchHttpClient.layer),
  ),
);

import { Clock, Effect, Latch, Schedule } from "effect";
import { api } from "../../convex/_generated/api.js";
import { inTab } from "./browser.ts";
import {
  cancelInBrowser,
  readFullEventPage,
  registerInBrowser,
  typeUntilFull,
} from "./browserVisitor.ts";
import type { Person } from "./cast.ts";
import { attempt, unexpectedReply } from "./client.ts";
import { correctAtPayment } from "./correctedPayments.ts";
import { visitFromAbroad } from "./datedEvents.ts";
import { deleteEventDuringPayment } from "./deletedEvent.ts";
import { doorsOpen, saveQr } from "./doorScenes.ts";
import { eventIdOf, openHelper } from "./doors.ts";
import { importDuringRush, importIntoFullFair, importOwnExport } from "./imports.ts";
import { heldTickets } from "./ledger.ts";
import type { HeldTicket } from "./ledger.ts";
import { leavePaymentAndReturn } from "./leavingPayment.ts";
import { editFromOlderPage, shareTablet } from "./olderPages.ts";
import {
  createEvent,
  deleteParticipant,
  exportBadgesAndDoorList,
  exportParticipants,
  sendCampaign,
  signInAsAdmin,
} from "./organizer.ts";
import { contestedTasting, questionsChange } from "./organizerChanges.ts";
import {
  deleteAndReturn,
  loseResendAnswer,
  loseWaitlistAnswer,
  registerAfterBounce,
  registerForTwoEvents,
  saveCode,
} from "./returns.ts";
import { OVERSOLD_RULE, PAYMENT_RULES, SEAT_RULES, SWARM_RULES } from "./rules.ts";
import type { RuleInfo } from "./rules.ts";
import { carryOn, checkNow, openSeats, shuffledHolders } from "./scenes.ts";
import { letPaymentExpire, visit } from "./visitor.ts";
import { readTable, reportProblem, takeMoment, waitFor } from "./world.ts";
import type { Scene, World } from "./world.ts";

const setUp: Scene = {
  name: "The organiser creates and publishes five events",
  run: Effect.fnUntraced(function* (world) {
    yield* signInAsAdmin(world, world.dashboard);

    yield* Effect.forEach(
      Object.values(world.events),
      (plan) => inTab(world, (tab) => createEvent(world, tab, plan)),
      { concurrency: "unbounded", discard: true },
    );

    const stored = yield* readTable(world.services, "events");

    for (const { key, name, slug, capacity, priceCents, sessions } of Object.values(world.events)) {
      const event = stored.find(({ _id }) => _id === world.eventIds.get(key));

      const isAsPlanned =
        event?.slug === slug &&
        event.capacity === (capacity ?? 0) &&
        event.ticketPriceCents === priceCents &&
        event.checkInSessions.length === Math.max(1, sessions.length);

      if (!isAsPlanned) {
        yield* reportProblem(world, `${name} was not saved the way the organiser filled it in`);
      }
    }
  }),
};

/**
 * Counts seats every second while people register and pay, because an event that is briefly oversold can look fine again once a payment expires. Anything shorter than a second can still be missed.
 */
const watchSeats = Effect.fnUntraced(function* (world: World) {
  const countSeats = Effect.gen(function* () {
    const ts = yield* takeMoment(world.services);
    const registrations = yield* readTable(world.services, "registrations", ts);
    const checkouts = yield* readTable(world.services, "checkoutSessions", ts);
    const at = Math.round(((yield* Clock.currentTimeMillis) - world.ledger.startedAt) / 1000);

    const oversold = Object.values(world.events).flatMap(({ key, name, capacity }) => {
      const isHere = ({ eventId }: { readonly eventId: string }) =>
        eventId === world.eventIds.get(key);

      const held = checkouts.filter(
        (checkout) => isHere(checkout) && checkout.status === "pending",
      );

      const taken = registrations.filter(isHere).length;

      return capacity !== null && taken + held.length > capacity
        ? [
            `${at} s in: ${name} has ${taken} registrations and ${held.length} unfinished payments for ${capacity} seats`,
          ]
        : [];
    });

    world.violations.push(...oversold.map((found) => ({ rule: OVERSOLD_RULE, found })));

    return oversold.length > 0;
  });

  yield* Effect.repeat(countSeats, {
    schedule: Schedule.spaced("1 second"),
    until: (isOversold) => isOversold,
  }).pipe(Effect.forkScoped);
});

const EXPORT_IN_A_RUSH: RuleInfo = {
  name: "An export taken while people register lists everyone who had a ticket, once",
  severity: "major",
  experience: "The organiser's spreadsheet misses people or counts them twice.",
};

/** The organiser exports the participants while more are registering. */
const exportDuringRush = Effect.fnUntraced(function* (world: World) {
  yield* waitFor(
    "Half the fair filling up",
    () => heldTickets(world.ledger, "fair").length * 2 >= world.sizes.fairSeats || undefined,
    120_000,
  );

  const before = heldTickets(world.ledger, "fair");
  const rows = yield* inTab(world, (tab) => exportParticipants(world, tab, "fair"));

  const found = before.flatMap(({ email }) => {
    const count = rows.filter((row) => row.Email === email).length;

    return count === 1 ? [] : [`${email} is in it ${count} times`];
  });

  world.violations.push(...found.map((text) => ({ rule: EXPORT_IN_A_RUSH, found: text })));
  world.ledger.reached.add("the organiser exported the participants during the rush");
});

const swarm: Scene = {
  name: "Registrations open and a swarm arrives",
  run: Effect.fnUntraced(function* (world) {
    yield* watchSeats(world);

    /** The rush starts while one visitor's form is open and half filled in. */
    const opens = yield* Latch.make();

    const browsers = [
      registerInBrowser(world, "fair", opens.open),
      registerInBrowser(world, "dinner"),
      Effect.andThen(
        opens.await,
        Effect.delay(registerInBrowser(world, "conference"), world.sizes.swarmMs * 0.4),
      ),
    ];

    /** If that form never opens, the crowd comes all the same. */
    const crowd = Effect.andThen(
      Effect.timeoutOption(opens.await, "30 seconds"),
      Effect.forEach(world.people, (person) => visit(world, person), {
        concurrency: "unbounded",
        discard: true,
      }),
    );

    yield* Effect.all(
      [
        crowd,
        ...[
          contestedTasting(world),
          exportDuringRush(world),
          registerForTwoEvents(world),
          importDuringRush(world),
          loseResendAnswer(world),
          visitFromAbroad(world),
          registerAfterBounce(world),
          leavePaymentAndReturn(world),
          typeUntilFull(world),
          world.sizes.codesExpire ? saveCode(world) : Effect.void,
          ...browsers,
        ].map(carryOn(world)),
      ],
      {
        concurrency: "unbounded",
        discard: true,
      },
    );
    yield* checkNow(world, "after the swarm", SWARM_RULES);
    yield* carryOn(world)(questionsChange(world));

    if (heldTickets(world.ledger, "fair").length >= world.sizes.fairSeats) {
      yield* carryOn(world)(readFullEventPage(world, "fair"));
      world.ledger.reached.add("a late visitor saw that the fair is full");
      yield* carryOn(world)(loseWaitlistAnswer(world));
      yield* carryOn(world)(importIntoFullFair(world));
    }
  }, Effect.scoped),
};

const cancellations: Scene = {
  name: "Some registrations are deleted and the waitlist is told",
  run: Effect.fnUntraced(function* (world) {
    const leaving = shuffledHolders(world, "fair", "cancellations");
    const [first, ...others] = leaving.slice(0, world.sizes.cancellations);
    const keeper = leaving.at(-1);

    if (!first || !keeper) return;

    yield* carryOn(world)(saveQr(world, "deleted", first));
    yield* carryOn(world)(saveQr(world, "expired", keeper));

    /** The other deletions use the same functions as that page, several at once. */
    const { client } = yield* openHelper(world, "the organiser", world.dashboard);

    const deleteOne = (ticket: HeldTicket) =>
      attempt(world.ledger, "Delete a registration", async () => {
        const { page } = await client.query(api.registrations.searchPage, {
          eventId: eventIdOf(world, "fair"),
          term: ticket.email,
          paginationOpts: { numItems: 50, cursor: null },
        });

        const found = page.find(({ attendeeEmail }) => attendeeEmail === ticket.email);

        if (!found) throw unexpectedReply("Find a participant", 0, `no ${ticket.email}`);

        await client.mutation(api.registrations.remove, { registrationId: found._id });
        world.ledger.removed.push(ticket);
      });

    const free = Effect.andThen(
      carryOn(world)(
        Effect.tap(deleteParticipant(world, world.dashboard, "fair", first.email), () =>
          Effect.sync(() => world.ledger.removed.push(first)),
        ),
      ),
      Effect.forEach(others, (ticket) => carryOn(world)(deleteOne(ticket)), {
        concurrency: "unbounded",
        discard: true,
      }),
    );

    yield* Effect.all(
      [
        openSeats(world, "fair", "a deleted registration", free, world.sizes.cancellations * 2),
        carryOn(world)(deleteAndReturn(world)),
      ],
      { concurrency: "unbounded", discard: true },
    );
    yield* checkNow(world, "after people came back for the freed spots", SEAT_RULES);
  }, Effect.scoped),
};

const paymentsFallThrough: Scene = {
  name: "Payments fall through at the full dinner",
  run: Effect.fnUntraced(function* (world) {
    const those = (plan: Person["payment"]) =>
      world.lingering.filter(({ person }) => person.payment === plan);

    const expire = Effect.forEach(
      those("expires"),
      (one) => carryOn(world)(letPaymentExpire(world, one)),
      { concurrency: "unbounded", discard: true },
    );

    const cancel = Effect.forEach(
      those("cancels"),
      (one) => carryOn(world)(cancelInBrowser(world, one)),
      { concurrency: 3, discard: true },
    );

    const openDinnerSeats = Effect.andThen(
      openSeats(world, "dinner", "an expired payment", expire, Number.POSITIVE_INFINITY),
      openSeats(world, "dinner", "a cancelled payment", cancel, Number.POSITIVE_INFINITY),
    );

    yield* Effect.all(
      [
        openDinnerSeats,
        carryOn(world)(deleteEventDuringPayment(world)),
        carryOn(world)(correctAtPayment(world)),
        carryOn(world)(editFromOlderPage(world)),
        carryOn(world)(shareTablet(world, world.staff.slice(world.sizes.helpers + 1))),
      ],
      { concurrency: "unbounded", discard: true },
    );
    yield* checkNow(world, "after payments fell through", PAYMENT_RULES);
  }, Effect.scoped),
};

/** What the campaign says to `name`. The organiser writes a placeholder there. */
const campaignText = (name: string) =>
  `Kia ora ${name}, doors open at ten. Bring a bag and a friend.`;

const announcements: Scene = {
  name: "The organiser emails everyone and prints badges and door lists",
  run: Effect.fnUntraced(function* (world) {
    const subject = "What to bring to the craft fair";

    const copies = heldTickets(world.ledger, "fair").map(({ email, name }) => ({
      to: email,
      text: campaignText(name),
    }));

    yield* sendCampaign(world, world.dashboard, "fair", {
      subject,
      text: campaignText("{{name}}"),
    });
    world.ledger.campaigns.push({ event: "fair", subject, copies });

    yield* Effect.forEach(
      Object.values(world.events),
      Effect.fnUntraced(function* ({ key, name }) {
        const offered = yield* inTab(world, (tab) => exportBadgesAndDoorList(world, tab, key));
        const holders = heldTickets(world.ledger, key).length;

        if (offered !== holders) {
          yield* reportProblem(world, `${name} offered ${offered} badges for ${holders} people`);
        }
      }),
      { concurrency: "unbounded", discard: true },
    );

    yield* waitFor("The campaign reaching everyone", () =>
      world.inbox.filter((email) => email.subject === subject).length >= copies.length
        ? true
        : undefined,
    ).pipe(Effect.ignore);

    yield* Effect.forEach(
      ["fair", "conference"] as const,
      (key) => carryOn(world)(importOwnExport(world, key)),
      { concurrency: "unbounded", discard: true },
    );
  }),
};

/** The day in order. To add a scenario, write a `Scene` and put it here. */
export const STORY: readonly Scene[] = [
  setUp,
  swarm,
  cancellations,
  paymentsFallThrough,
  announcements,
  doorsOpen,
];

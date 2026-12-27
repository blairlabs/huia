/// <reference types="node" />
import path from "node:path";
import { Clock, Effect, Latch, Queue, Schedule } from "effect";
import type { Page } from "playwright-core";
import { api } from "../../convex/_generated/api.js";
import { inBrowser, inTab, launchBrowser, openBrowserPage, typeCode } from "./browser.ts";
import type { EventKey, Person } from "./cast.ts";
import { attempt, unexpectedReply } from "./client.ts";
import type { Broken, Refused } from "./client.ts";
import {
  admit,
  eventIdOf,
  openHelper,
  openTicket,
  scan,
  scanWithCamera,
  watchSession,
} from "./doors.ts";
import type { Helper, ShownSession } from "./doors.ts";
import { readStoredState } from "./finalState.ts";
import type { StoredState } from "./finalState.ts";
import { causeOf, heldTickets, note, waitingFor } from "./ledger.ts";
import type { HeldTicket } from "./ledger.ts";
import {
  createEvent,
  deleteParticipant,
  exportBadgesAndDoorList,
  grantHelperRole,
  sendCampaign,
  signInAsAdmin,
  signInAsHelper,
  switchSession,
} from "./organizer.ts";
import { randomFor } from "./random.ts";
import { OVERSOLD_RULE, PAYMENT_RULES, SEAT_RULES, SWARM_RULES, brokenRules } from "./rules.ts";
import type { Rule } from "./rules.ts";
import { comeBack, letPaymentExpire, spotOpenedSubject, visit } from "./visitor.ts";
import { StoryError, readTable, reportProblem, takeMoment, waitFor } from "./world.ts";
import type { Lingering, Scene, World } from "./world.ts";

/** Checks `rules` against the database at a quiet moment, so that a later step can't hide what went wrong. */
const checkNow = Effect.fnUntraced(function* (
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
const carryOn =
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

const setUp: Scene = {
  name: "The organiser creates and publishes three events",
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

const lastSegment = (url: string) => new URL(url).pathname.split("/").at(-1) ?? "";

const BROWSER_ANSWERS = {
  "Dietary requirements": 'Vegetarian, no "mystery" soup',
  Workshop: "Pottery",
};

/** Presses a form's button until the app sends a code, waiting as long as the page says when it refuses. */
const askForCodeInBrowser = Effect.fnUntraced(function* (
  world: World,
  page: Page,
  event: EventKey,
  button: string,
) {
  const codeStep = page.getByRole("button", { name: "Verify email" });
  const refusal = page.getByText(/Too many|Try again in|Wait \d+/).first();

  for (let waits = 0; waits < 4; waits += 1) {
    const message = yield* inBrowser(world, "Ask for a code in the form", async () => {
      await page.getByRole("button", { name: button }).click();
      await codeStep.or(refusal).first().waitFor();

      return (await codeStep.isVisible()) ? null : await refusal.innerText();
    });

    if (message === null) return;

    world.ledger.browserRefusals.shown += 1;
    world.ledger.refusals.push({
      step: "Ask for a verification code",
      message,
      cause: causeOf(message),
    });

    if (waits > 0) {
      const who = `the browser visitor at the ${event}`;

      world.ledger.waitsInVain.push({ event, who, message, waits, gaveUp: waits === 3 });
    }

    yield* Effect.sleep(61_000);
  }

  return yield* new StoryError({
    operation: "Ask for a code in the form",
    reason: "TimedOut",
    message: `The browser visitor at the ${event} was refused a code four times, a minute apart.`,
  });
});

/** Registers one person through the real pages: the form, the spam check, the emailed code and, for the dinner, the payment page. `formIsOpen` finishes once the form is on screen and partly filled in. */
const registerInBrowser = Effect.fnUntraced(function* (
  world: World,
  event: EventKey,
  formIsOpen: Effect.Effect<unknown> = Effect.void,
) {
  const { slug, name: eventName } = world.events[event];
  const email = `${event}.browser@example.org`;
  const name = "Bea O'Browser";
  const answers = event === "fair" ? BROWSER_ANSWERS : {};
  const page = yield* openBrowserPage(world, `Visitor in a browser at the ${event}`);

  yield* inBrowser(world, "Open the registration form", async () => {
    await page.goto(`${world.services.appUrl}/events/${slug}`);
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Register" }).click();
    await page.getByRole("textbox", { name: "Full name" }).fill(name);
  });
  yield* formIsOpen;
  yield* inBrowser(world, "Fill in the registration form", async () => {
    await page.getByRole("textbox", { name: "Email" }).fill(email);

    if (event === "fair") {
      await page
        .getByRole("textbox", { name: "Dietary requirements" })
        .fill(BROWSER_ANSWERS["Dietary requirements"]);
      await page.getByRole("combobox", { name: "Workshop" }).click();
      await page.getByRole("option", { name: BROWSER_ANSWERS.Workshop }).click();
    }

    /** The spam check starts by itself once someone types in the form. */
    await page.getByRole("checkbox", { name: "Verified" }).waitFor();
  });
  yield* askForCodeInBrowser(
    world,
    page,
    event,
    event === "dinner" ? "Continue to payment" : "Complete registration",
  );

  const code = yield* waitFor("The browser visitor's verification email", () =>
    world.inbox.find(
      ({ to, subject }) => to === email && subject.endsWith(`verification code for ${eventName}`),
    ),
  );

  const sessionId = yield* inBrowser(world, "Enter the emailed code and get a ticket", async () => {
    let checkout: string | undefined;

    await typeCode(page, code.subject.slice(0, 6));

    if (event === "dinner") {
      await page.waitForURL(`${world.services.stripeUrl}/checkout/**`);
      checkout = lastSegment(page.url());
      await page.getByRole("button", { name: /^Pay/ }).first().click();
      await page
        .getByRole("link", { name: /ticket/i })
        .or(page.getByRole("button", { name: /ticket/i }))
        .first()
        .click();
    }

    await page.waitForURL(/\/t\/[\w-]+/);

    return checkout;
  });

  const accessToken = lastSegment(page.url());
  const paidCents = event === "dinner" ? world.events.dinner.priceCents : null;

  if (sessionId !== undefined && paidCents !== null) {
    world.ledger.payments.push({ event, email, sessionId, cents: paidCents });
  }

  world.ledger.tickets.push({ event, email, name, answers, accessToken, paidCents });
  world.ledger.outcomes.set(`${event}-browser`, { event, outcome: "registered" });
  world.ledger.reached.add("a real browser registered while the crowd was registering");
  yield* note(world.ledger, `${email} registered through the real pages`);
}, Effect.scoped);

/** Saves a ticket's QR code, as someone who takes a screenshot of it does. */
const saveQr = Effect.fnUntraced(function* (
  world: World,
  use: "deleted" | "expired",
  ticket: HeldTicket,
) {
  const { showQr } = yield* openTicket(world, ticket);
  const payload = yield* showQr;

  if (payload === null) {
    return yield* reportProblem(world, `${ticket.email} has no QR code to save`);
  }

  world.savedQrs.set(use, { ticket, payload, savedAt: yield* Clock.currentTimeMillis });
}, Effect.scoped);

/** Opens a full event's page, where someone new must be told why they can't have a ticket and what they can do instead. */
const readFullEventPage = Effect.fnUntraced(function* (world: World, event: EventKey) {
  const page = yield* openBrowserPage(world, `Late visitor at the ${event}`);

  yield* inBrowser(world, "Read that an event is full", async () => {
    await page.goto(`${world.services.appUrl}/events/${world.events[event].slug}`);
    await page.getByText("This event is full").first().waitFor();
    await page
      .getByRole("button", { name: /waitlist/i })
      .first()
      .waitFor();
  });
}, Effect.scoped);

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

const swarm: Scene = {
  name: "Registrations open and a swarm arrives",
  run: Effect.fnUntraced(function* (world) {
    yield* watchSeats(world);

    /** The rush starts while one visitor's form is open and half filled in. */
    const opens = yield* Latch.make();

    const browsers = [
      registerInBrowser(world, "fair", opens.open),
      Effect.andThen(opens.await, registerInBrowser(world, "dinner")),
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

    yield* Effect.all([crowd, ...browsers.map(carryOn(world))], {
      concurrency: "unbounded",
      discard: true,
    });
    yield* checkNow(world, "after the swarm", SWARM_RULES);

    if (heldTickets(world.ledger, "fair").length >= world.sizes.fairSeats) {
      yield* carryOn(world)(readFullEventPage(world, "fair"));
      world.ledger.reached.add("a late visitor saw that the fair is full");
    }
  }, Effect.scoped),
};

/** People who hold a ticket and are not one of the browser visitors, in an order the seed decides. */
function shuffledHolders(world: World, event: EventKey, purpose: string): HeldTicket[] {
  const holders = heldTickets(world.ledger, event)
    .filter(({ email }) => !email.includes(".browser@"))
    .toSorted((a, b) => a.email.localeCompare(b.email));

  return randomFor(world.seed, purpose).shuffle(holders);
}

/**
 * Frees seats at a full event with `free`, gives the app time to tell the people waiting, and lets up to `returning` of those who were told come back.
 *
 * Whether everyone was told is for the rules to judge, so nobody being told is not a failure here.
 */
const openSeats = Effect.fnUntraced(function* <R>(
  world: World,
  event: EventKey,
  how: string,
  free: Effect.Effect<void, never, R>,
  returning: number,
) {
  const waiting = waitingFor(world.ledger, event);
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
    .shuffle(world.people.filter((person) => person.event === event && told().has(person.email)))
    .slice(0, returning);

  yield* Effect.forEach(comingBack, (person: Person) => comeBack(world, person), {
    concurrency: "unbounded",
    discard: true,
  });
});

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

    yield* openSeats(world, "fair", "a deleted registration", free, world.sizes.cancellations * 2);
    yield* checkNow(world, "after people came back for the freed spots", SEAT_RULES);
  }, Effect.scoped),
};

/** Presses Cancel on the payment page in a real browser, which leads back to the event. */
const cancelInBrowser = Effect.fnUntraced(function* (
  world: World,
  { person, sessionId, submissionKey }: Lingering,
) {
  const page = yield* openBrowserPage(world, `${person.id} at the payment page`);
  const { slug } = world.events.dinner;

  yield* inBrowser(world, "Cancel at payment", async () => {
    /** This person filled the form in without a browser, so their tab's memory of it is put back first. */
    await page.addInitScript(([key, value]) => sessionStorage.setItem(key, value), [
      `huia:checkout-attempt:${slug}`,
      submissionKey,
    ] as const);
    await page.goto(`${world.services.stripeUrl}/checkout/${sessionId}`);
    await page.getByRole("link", { name: "Cancel" }).click();
    await page.waitForURL(`${world.services.appUrl}/events/${slug}/**`);
  });
  world.ledger.cancelledPayments.push({ sessionId, email: person.email });
  world.ledger.outcomes.set(person.id, { event: person.event, outcome: "cancelled at payment" });
  world.ledger.reached.add("someone cancelled at payment");
  yield* inBrowser(world, "See the form again after cancelling at payment", () =>
    page.getByRole("textbox", { name: "Full name" }).waitFor(),
  );
}, Effect.scoped);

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

    yield* openSeats(world, "dinner", "an expired payment", expire, Number.POSITIVE_INFINITY);
    yield* openSeats(world, "dinner", "a cancelled payment", cancel, Number.POSITIVE_INFINITY);
    yield* checkNow(world, "after payments fell through", PAYMENT_RULES);
  }, Effect.scoped),
};

const CAMPAIGN_TEXT = "Doors open at ten. Bring a bag and a friend.";

const announcements: Scene = {
  name: "The organiser emails everyone and prints badges and door lists",
  run: Effect.fnUntraced(function* (world) {
    const subject = "What to bring to the craft fair";
    const to = heldTickets(world.ledger, "fair").map(({ email }) => email);

    yield* sendCampaign(world, world.dashboard, "fair", {
      subject,
      text: CAMPAIGN_TEXT,
    });
    world.ledger.campaigns.push({ event: "fair", subject, text: CAMPAIGN_TEXT, to });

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
      world.inbox.filter((email) => email.subject === subject).length >= to.length
        ? true
        : undefined,
    ).pipe(Effect.ignore);
  }),
};

/** How a guest is scanned: usually once, sometimes at two doors at nearly the same moment, sometimes again later. */
type Manner = "once" | "twice at once" | "again later";

const MANNERS: readonly Manner[] = ["once", "twice at once", "once", "again later", "once", "once"];

type Guest = { readonly ticket: HeldTicket; readonly manner: Manner };

type Door = {
  readonly helper: Helper;
  readonly session: (event: EventKey) => ShownSession;
};

/** Every helper's page keeps the events live, so a changed session reaches them without a reload. */
const openDoor = Effect.fnUntraced(function* (world: World, helper: Helper) {
  const fair = yield* watchSession(world, helper, "fair");
  const dinner = yield* watchSession(world, helper, "dinner");
  const conference = yield* watchSession(world, helper, "conference");
  const sessions = { fair, dinner, conference };
  const door: Door = { helper, session: (event) => sessions[event]() };

  return door;
});

const letIn = Effect.fnUntraced(function* (
  world: World,
  door: Door,
  otherDoor: Door,
  { ticket, manner }: Guest,
) {
  const { event, accessToken } = ticket;

  if (manner === "once") {
    return yield* admit(world, door.helper, () => door.session(event), ticket);
  }

  const { showQr, seeCheckedIn } = yield* openTicket(world, ticket);
  const payload = yield* showQr;

  if (payload === null) {
    return yield* reportProblem(world, `${ticket.email} has no QR code before being checked in`);
  }

  const scanAt = (at: Door, expected: ("checked in" | "already checked in")[]) =>
    scan(world, at.helper, {
      event,
      readSession: () => at.session(event),
      accessToken,
      payload,
      expected,
    });

  if (manner === "twice at once") {
    yield* Effect.forEach(
      [door, otherDoor],
      (at) => scanAt(at, ["checked in", "already checked in"]),
      { concurrency: "unbounded", discard: true },
    );

    if (door !== otherDoor) world.ledger.reached.add("one ticket was scanned at two doors at once");
  } else {
    yield* scanAt(door, ["checked in"]);
    yield* scanAt(otherDoor, ["already checked in"]);
  }

  yield* seeCheckedIn;
}, Effect.scoped);

/** Guests queue as they arrive, and each helper takes the next one as soon as they are free. */
const runDoors = Effect.fnUntraced(function* (
  world: World,
  doors: readonly Door[],
  guests: readonly Guest[],
) {
  const line = yield* Queue.unbounded<Guest>();
  const arrivals = new Map(world.people.map((person) => [person.email, person.reachesDoorAfterMs]));

  yield* Effect.forEach(
    guests,
    (guest) =>
      Effect.andThen(Effect.sleep(arrivals.get(guest.ticket.email) ?? 0), Queue.offer(line, guest)),
    { concurrency: "unbounded", discard: true },
  ).pipe(Effect.forkScoped);

  let remaining = guests.length;

  yield* Effect.forEach(
    doors,
    Effect.fnUntraced(function* (door, index) {
      const otherDoor = doors[(index + 1) % doors.length] ?? door;
      const pause = randomFor(world.seed, `helper ${index}`);

      while (remaining > 0) {
        remaining -= 1;

        yield* carryOn(world)(letIn(world, door, otherDoor, yield* Queue.take(line)));
        yield* Effect.sleep(pause.int(50, 400));
      }
    }),
    { concurrency: "unbounded", discard: true },
  );
}, Effect.scoped);

/** One helper's network drops while a scan is on its way, and comes back a few seconds later. */
const scanWhileOffline = Effect.fnUntraced(function* (
  world: World,
  { helper, session }: Door,
  ticket: HeldTicket,
) {
  const { showQr, seeCheckedIn } = yield* openTicket(world, ticket);
  const payload = yield* showQr;

  if (payload === null) {
    return yield* reportProblem(world, `${ticket.email} has no QR code before being checked in`);
  }

  yield* note(world.ledger, `${helper.name} loses the network during a scan`);
  yield* Effect.all(
    [
      /** First in the list, so that it is ready before the scan is sent. */
      helper.cutDuringNextScan.pipe(
        Effect.andThen(Effect.sleep("4 seconds")),
        Effect.andThen(helper.restore),
      ),
      scan(world, helper, {
        event: ticket.event,
        readSession: () => session(ticket.event),
        accessToken: ticket.accessToken,
        payload,
        expected: ["checked in"],
        step: "Scan a ticket while the network drops",
      }),
    ],
    { concurrency: "unbounded", discard: true },
  );
  yield* seeCheckedIn;
  world.ledger.reached.add("a helper lost the network with a scan on its way");
  yield* note(world.ledger, `${helper.name} is back online`);
}, Effect.scoped);

/** Someone whose payment is disputed on the way in: first suspended, then void once the bank sides with them. */
const scanDisputedTicket = Effect.fnUntraced(function* (
  world: World,
  { helper, session }: Door,
  ticket: HeldTicket,
) {
  const { event, accessToken } = ticket;
  const payment = world.ledger.payments.find(({ email }) => email === ticket.email);
  const { showQr, seeRestriction } = yield* openTicket(world, ticket);
  const payload = yield* showQr;

  if (!payment || payload === null) {
    return yield* reportProblem(world, `${ticket.email} paid but has no payment or no QR code`);
  }

  const steps = [
    { stripeStatus: "needs_response", kind: "suspended" },
    { stripeStatus: "lost", kind: "void" },
  ] as const;

  for (const { stripeStatus, kind } of steps) {
    /** A void ticket gives its seat back, and the dinner hasn't started. */
    if (kind === "void") {
      world.ledger.lostPayments.add(accessToken);
      world.ledger.openings.push({
        event,
        at: yield* Clock.currentTimeMillis,
        how: "a voided ticket",
        waiting: waitingFor(world.ledger, event),
      });
    }

    yield* attempt(world.ledger, "Dispute a payment", async () => {
      const reply = await fetch(
        `${world.services.stripeUrl}/checkout/${payment.sessionId}/dispute/${stripeStatus}`,
        { method: "POST" },
      );

      if (!reply.ok) throw unexpectedReply("Dispute a payment", reply.status);
    });
    yield* seeRestriction(kind);
    yield* scan(world, helper, {
      event: ticket.event,
      readSession: () => session(ticket.event),
      accessToken: ticket.accessToken,
      payload,
      expected: [`ticket ${kind}`],
    });
  }

  world.ledger.reached.add("a disputed ticket was refused as suspended, then void");
}, Effect.scoped);

/** Longest a QR code can still be accepted after it was shown: its own 30 seconds and one step either side. */
const QR_LIFETIME_MS = 61_000;

const scanWrongCodes = Effect.fnUntraced(function* (
  world: World,
  { helper, session }: Door,
  fairGoer: HeldTicket,
) {
  const { showQr } = yield* openTicket(world, fairGoer);
  const payload = yield* showQr;

  if (payload !== null) {
    yield* scan(world, helper, {
      event: "conference",
      readSession: () => session("conference"),
      accessToken: fairGoer.accessToken,
      payload,
      expected: ["ticket for another event"],
    });
  }

  yield* scan(world, helper, {
    event: "fair",
    readSession: () => session("fair"),
    accessToken: null,
    payload: "https://example.org/menu",
    expected: ["ticket QR code unreadable"],
  });

  const deleted = world.savedQrs.get("deleted");

  if (deleted) {
    yield* scan(world, helper, {
      event: "fair",
      readSession: () => session("fair"),
      accessToken: deleted.ticket.accessToken,
      payload: deleted.payload,
      expected: ["ticket deleted"],
    });
  }

  const expired = world.savedQrs.get("expired");

  if (expired) {
    const age = (yield* Clock.currentTimeMillis) - expired.savedAt;

    yield* Effect.sleep(Math.max(0, QR_LIFETIME_MS - age));
    yield* scan(world, helper, {
      event: "fair",
      readSession: () => session("fair"),
      accessToken: expired.ticket.accessToken,
      payload: expired.payload,
      expected: ["ticket QR code expired"],
    });
  }

  if (payload !== null && deleted && expired) {
    world.ledger.reached.add("a deleted, an expired and another event's ticket were refused");
  }
}, Effect.scoped);

const openHelpers = Effect.fnUntraced(function* (world: World) {
  const pages: Page[] = [];

  for (const account of world.staff) {
    const page = yield* openBrowserPage(world, `${account.givenName}'s browser`);

    yield* signInAsHelper(world, page, account);
    yield* grantHelperRole(world, world.dashboard, account);
    pages.push(page);
  }

  return yield* Effect.forEach(
    pages,
    Effect.fnUntraced(function* (page, index) {
      const helper = yield* openHelper(world, world.staff[index]?.givenName ?? "Helper", page);

      return yield* openDoor(world, helper);
    }),
  );
});

/** Signs a helper in to a browser whose camera plays `cameraFile`, then scans `ticket` with it. */
const scanInRealBrowser = Effect.fnUntraced(function* (world: World, ticket: HeldTicket) {
  const cameraFile = path.join(world.directory, "camera.y4m");
  const [account] = world.staff;

  if (!account) return;

  const browser = yield* launchBrowser([
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-video-capture=${cameraFile}`,
  ]).pipe(Effect.orDie);

  const page = yield* openBrowserPage(world, "Helper with a camera", browser);

  yield* signInAsHelper(world, page, account);
  yield* carryOn(world)(scanWithCamera(world, page, account.givenName, cameraFile, ticket));
}, Effect.scoped);

const doorsOpen: Scene = {
  name: "Doors open and helpers scan tickets",
  run: Effect.fnUntraced(function* (world) {
    const doors = yield* openHelpers(world);
    const [offlineDoor, problemDoor] = doors;

    if (!offlineDoor || !problemDoor) return;

    const noShows = new Set(world.people.filter(({ noShow }) => noShow).map(({ email }) => email));

    const arriving = (event: EventKey) =>
      shuffledHolders(world, event, `doors ${event}`).filter(({ email }) => !noShows.has(email));

    const expired = world.savedQrs.get("expired")?.ticket.accessToken;

    const [onCamera, offline, ...fair] = arriving("fair").filter(
      ({ accessToken }) => accessToken !== expired,
    );

    const disputed = shuffledHolders(world, "dinner", "doors dinner").find(
      ({ paidCents }) => paidCents !== null,
    );

    const dinner = arriving("dinner").filter((ticket) => ticket !== disputed);
    const conference = arriving("conference");
    const [fairGoer] = fair;

    const guests = [...fair, ...dinner, ...conference.slice(1)].map((ticket, index): Guest => ({
      ticket,
      manner: MANNERS[index % MANNERS.length] ?? "once",
    }));

    yield* Effect.all(
      [
        runDoors(world, doors.slice(1), guests),
        offline ? carryOn(world)(scanWhileOffline(world, offlineDoor, offline)) : Effect.void,
        disputed ? carryOn(world)(scanDisputedTicket(world, problemDoor, disputed)) : Effect.void,
        fairGoer ? carryOn(world)(scanWrongCodes(world, problemDoor, fairGoer)) : Effect.void,
        onCamera ? scanInRealBrowser(world, onCamera) : Effect.void,
      ],
      { concurrency: "unbounded", discard: true },
    );

    /** One person comes only later and one only at first, so that mixed-up sessions would show. */
    for (const session of world.events.conference.sessions.slice(1)) {
      yield* switchSession(world, world.dashboard, "conference", session);
      yield* runDoors(
        world,
        doors,
        conference.slice(0, -1).map((ticket): Guest => ({ ticket, manner: "once" })),
      );
    }

    yield* checkNow(world, "after the doors", SEAT_RULES);
  }, Effect.scoped),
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

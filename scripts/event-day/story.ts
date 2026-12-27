/// <reference types="node" />
import path from "node:path";
import { Clock, Effect, Queue, Schedule } from "effect";
import type { Page } from "playwright-core";
import { api } from "../../convex/_generated/api.js";
import { inBrowser, inTab, launchBrowser, openBrowserPage, typeCode } from "./browser.ts";
import type { EventKey, Person } from "./cast.ts";
import { attempt, unexpectedReply } from "./client.ts";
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
import { heldTickets, note } from "./ledger.ts";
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
import { OFFER_RULES, OVERSOLD_RULE, SEAT_RULES, SWARM_RULES, brokenRules } from "./rules.ts";
import type { Rule } from "./rules.ts";
import { comeBack, spotOpenedSubject, visit } from "./visitor.ts";
import { StoryError, readTable, reportProblem, waitFor } from "./world.ts";
import type { Scene, World } from "./world.ts";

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

/** Turns a request the app refused or broke into a failure of the story, for steps that must work. */
const mustWork = Effect.mapError(
  (failure: { readonly operation: string; readonly message: string }) =>
    failure instanceof StoryError
      ? failure
      : new StoryError({
          operation: failure.operation,
          reason: "Unexpected",
          message: `"${failure.operation}" should have worked: ${failure.message}`,
          cause: failure,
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

/** Registers one person through the real pages: the form, the spam check, the emailed code and, for the dinner, the payment page. */
const registerInBrowser = Effect.fnUntraced(function* (world: World, event: EventKey) {
  const { slug, name: eventName } = world.events[event];
  const email = `${event}.browser@example.org`;
  const page = yield* openBrowserPage(world, `Visitor in a browser at the ${event}`);

  yield* inBrowser(world, "Fill in the registration form", async () => {
    await page.goto(`${world.services.appUrl}/events/${slug}`);
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Register" }).click();
    await page.getByRole("textbox", { name: "Full name" }).fill("Bea Browser");
    await page.getByRole("textbox", { name: "Email" }).fill(email);

    if (event === "fair") {
      await page.getByRole("textbox", { name: "Dietary requirements" }).fill("Vegetarian");
      await page.getByRole("combobox", { name: "Workshop" }).click();
      await page.getByRole("option", { name: "Pottery" }).click();
    }

    /** The spam check starts by itself once someone types in the form. */
    await page.getByRole("checkbox", { name: "Verified" }).waitFor();
    await page
      .getByRole("button", {
        name: event === "dinner" ? "Continue to payment" : "Complete registration",
      })
      .click();
  });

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

  world.ledger.tickets.push({ event, email, accessToken, paidCents });
  world.ledger.outcomes.set(`${event}-browser`, { event, outcome: "registered" });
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

  if (payload === null) return;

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
 * Counts seats every second while people register and pay, because an event that is briefly oversold can look fine again once a payment expires.
 *
 * It reads registrations before unfinished payments, so a payment that completes in between is missed for a second rather than counted twice.
 */
const watchSeats = Effect.fnUntraced(function* (world: World) {
  const countSeats = Effect.gen(function* () {
    const registrations = yield* readTable(world.services, "registrations");
    const checkouts = yield* readTable(world.services, "checkoutSessions");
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
    yield* Effect.all([registerInBrowser(world, "fair"), registerInBrowser(world, "dinner")], {
      concurrency: "unbounded",
      discard: true,
    });
    yield* Effect.forEach(world.people, (person) => visit(world, person), {
      concurrency: "unbounded",
      discard: true,
    });
    yield* checkNow(world, "after the swarm", SWARM_RULES);

    if (heldTickets(world.ledger, "fair").length === world.sizes.fairSeats) {
      yield* readFullEventPage(world, "fair");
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

const cancellations: Scene = {
  name: "Some registrations are cancelled and the waitlist is told",
  run: Effect.fnUntraced(function* (world) {
    const { fair } = world.events;
    const leaving = shuffledHolders(world, "fair", "cancellations");
    const [first, ...others] = leaving.slice(0, world.sizes.cancellations);
    const keeper = leaving.at(-1);

    if (!first || !keeper) return;

    yield* mustWork(saveQr(world, "deleted", first));
    yield* mustWork(saveQr(world, "expired", keeper));

    const waiting = new Set(
      world.ledger.waitlisted.filter(({ event }) => event === "fair").map(({ email }) => email),
    );

    yield* deleteParticipant(world, world.dashboard, "fair", first.email);
    world.ledger.removed.push(first);

    /** The other cancellations use the same function as that page, several at once. */
    const { client } = yield* openHelper(world, "the organiser", world.dashboard);
    yield* Effect.forEach(
      others,
      Effect.fnUntraced(function* (ticket) {
        yield* mustWork(
          attempt(world.ledger, "Delete a registration", async () => {
            const matches = await client.query(api.registrations.searchForEvent, {
              eventId: eventIdOf(world, "fair"),
              term: ticket.email,
            });

            for (const { _id, attendeeEmail } of matches) {
              if (attendeeEmail === ticket.email)
                await client.mutation(api.registrations.remove, { registrationId: _id });
            }
          }),
        );
        world.ledger.removed.push(ticket);
      }),
      { concurrency: "unbounded", discard: true },
    );

    /** A missing offer is for the rules to report, so running out of time here is not a failure. */
    const offered = () =>
      new Set(
        world.inbox
          .filter(({ subject }) => subject === spotOpenedSubject(fair.name))
          .map(({ to }) => to),
      );

    yield* waitFor("Offers to everyone on the waitlist", () =>
      offered().size >= waiting.size ? true : undefined,
    ).pipe(Effect.ignore);
    yield* checkNow(world, "after the cancellations", [...SEAT_RULES, ...OFFER_RULES]);

    /** About twice as many people come back as there are spots, and the first ones win. */
    const returning = randomFor(world.seed, "returning")
      .shuffle(world.people.filter(({ event, email }) => event === "fair" && offered().has(email)))
      .slice(0, world.sizes.cancellations * 2);

    yield* Effect.forEach(returning, (person: Person) => comeBack(world, person), {
      concurrency: "unbounded",
      discard: true,
    });
    yield* checkNow(world, "after people came back for the freed spots", SWARM_RULES);
  }, Effect.scoped),
};

const announcements: Scene = {
  name: "The organiser emails everyone and prints badges and door lists",
  run: Effect.fnUntraced(function* (world) {
    const subject = "What to bring to the craft fair";
    const to = heldTickets(world.ledger, "fair").map(({ email }) => email);

    yield* sendCampaign(world, world.dashboard, "fair", {
      subject,
      text: "Doors open at ten. Bring a bag and a friend.",
    });
    world.ledger.campaigns.push({ event: "fair", subject, to });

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
      session: at.session(event),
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

        yield* mustWork(letIn(world, door, otherDoor, yield* Queue.take(line)));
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

  if (payload === null) return;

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
        session: session(ticket.event),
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
  const payment = world.ledger.payments.find(({ email }) => email === ticket.email);
  const { showQr, seeRestriction } = yield* openTicket(world, ticket);
  const payload = yield* showQr;

  if (!payment || payload === null) return;

  const steps = [
    { stripeStatus: "needs_response", kind: "suspended" },
    { stripeStatus: "lost", kind: "void" },
  ] as const;

  for (const { stripeStatus, kind } of steps) {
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
      session: session(ticket.event),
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
      session: session("conference"),
      accessToken: fairGoer.accessToken,
      payload,
      expected: ["ticket for another event"],
    });
  }

  yield* scan(world, helper, {
    event: "fair",
    session: session("fair"),
    accessToken: null,
    payload: "https://example.org/menu",
    expected: ["ticket QR code unreadable"],
  });

  const deleted = world.savedQrs.get("deleted");

  if (deleted) {
    yield* scan(world, helper, {
      event: "fair",
      session: session("fair"),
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
      session: session("fair"),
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
  yield* mustWork(scanWithCamera(world, page, account.givenName, cameraFile, ticket));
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

    const guests = [...fair, ...dinner, ...conference].map((ticket, index): Guest => ({
      ticket,
      manner: MANNERS[index % MANNERS.length] ?? "once",
    }));

    yield* Effect.all(
      [
        runDoors(world, doors.slice(1), guests),
        offline ? mustWork(scanWhileOffline(world, offlineDoor, offline)) : Effect.void,
        disputed ? mustWork(scanDisputedTicket(world, problemDoor, disputed)) : Effect.void,
        fairGoer ? mustWork(scanWrongCodes(world, problemDoor, fairGoer)) : Effect.void,
        onCamera ? scanInRealBrowser(world, onCamera) : Effect.void,
      ],
      { concurrency: "unbounded", discard: true },
    );

    for (const session of world.events.conference.sessions.slice(1)) {
      yield* switchSession(world, world.dashboard, "conference", session);
      yield* runDoors(
        world,
        doors,
        conference.map((ticket): Guest => ({ ticket, manner: "once" })),
      );
    }

    yield* checkNow(world, "after the doors", SEAT_RULES);
  }, Effect.scoped),
};

/** The day in order. To add a scenario, write a `Scene` and put it here. */
export const STORY: readonly Scene[] = [setUp, swarm, cancellations, announcements, doorsOpen];

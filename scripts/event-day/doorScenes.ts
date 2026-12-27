/// <reference types="node" />
import path from "node:path";
import { Clock, Effect, Queue } from "effect";
import type { Page } from "playwright-core";
import { api } from "../../convex/_generated/api.js";
import { controlNetwork, inTab, launchBrowser, openBrowserPage } from "./browser.ts";
import { planGuest } from "./cast.ts";
import type { EventKey } from "./cast.ts";
import { attempt, unexpectedReply, whileCutOff } from "./client.ts";
import {
  admit,
  checkInByName,
  findAtDoor,
  openHelper,
  openTicket,
  reloadWithoutNetwork,
  scan,
  scanWithCamera,
  scanWithoutNetwork,
  undoCheckIn,
  watchSession,
} from "./doors.ts";
import type { Helper, ShownSession } from "./doors.ts";
import { isImported } from "./imports.ts";
import { heldTickets, note, waitingFor } from "./ledger.ts";
import type { HeldTicket } from "./ledger.ts";
import { changeContact } from "./olderPages.ts";
import { grantHelperRole, sendCampaign, signInAsHelper, switchSession } from "./organizer.ts";
import { randomFor } from "./random.ts";
import { useSavedCodes } from "./returns.ts";
import { SEAT_RULES } from "./rules.ts";
import { carryOn, checkNow, shuffledHolders } from "./scenes.ts";
import type { StaffAccount } from "./services.ts";
import { visit } from "./visitor.ts";
import { reportProblem } from "./world.ts";
import type { Scene, World } from "./world.ts";

/** Saves a ticket's QR code, as someone who takes a screenshot of it does. */
export const saveQr = Effect.fnUntraced(function* (
  world: World,
  use: "deleted" | "expired",
  ticket: HeldTicket,
) {
  const { showQr } = yield* openTicket(world, ticket);
  const payload = yield* showQr;

  world.savedQrs.set(use, { ticket, payload, savedAt: yield* Clock.currentTimeMillis });
}, Effect.scoped);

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
  const tasting = yield* watchSession(world, helper, "tasting");
  const workshop = yield* watchSession(world, helper, "workshop");
  const sessions = { fair, dinner, conference, tasting, workshop };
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

/** What the email at the door says to `name`. The awkward names are all at the conference, where each has to reach its owner as it was typed. */
const doorText = (name: string) => `Kia ora ${name}, come to the side door.`;

/** People who never registered turn up at the conference. They register on their phones and are scanned at once, while the organiser emails everyone and changes the contact. */
const registerAtTheDoor = Effect.fnUntraced(function* (world: World, { helper, session }: Door) {
  const subject = "Where to go when you arrive";

  const held = heldTickets(world.ledger, "conference").filter(
    ({ email }) => !world.ledger.bounced.has(email),
  );

  const arrive = Effect.fnUntraced(function* (index: number) {
    const person = {
      ...planGuest(world.seed, "conference", `Walkup${index}`),
      arrivesAfterMs: index * 300,
    };

    yield* visit(world, person);

    const ticket = heldTickets(world.ledger, "conference").find(
      ({ email }) => email === person.email,
    );

    if (!ticket) {
      return yield* reportProblem(world, `${person.id} stood at the door and got no ticket`);
    }

    yield* admit(world, helper, () => session("conference"), ticket);
  }, Effect.scoped);

  const walkUps = Array.from({ length: world.sizes.walkUps }, (_, index) => index);

  yield* Effect.all(
    [
      Effect.forEach(walkUps, (index) => carryOn(world)(arrive(index)), {
        concurrency: "unbounded",
        discard: true,
      }),
      inTab(world, (tab) =>
        sendCampaign(world, tab, "conference", {
          subject,
          text: doorText("{{name}}"),
        }),
      ),
      changeContact(world),
    ],
    { concurrency: "unbounded", discard: true },
  );

  world.ledger.campaigns.push({
    event: "conference",
    subject,
    copies: held.map(({ email, name }) => ({ to: email, text: doorText(name) })),
    late: heldTickets(world.ledger, "conference")
      .filter((ticket) => !held.includes(ticket))
      .map(({ email }) => email),
  });
  world.ledger.reached.add("people registered at the door while an email went out");
});

/** One helper's network drops while a scan is on its way, and comes back a few seconds later. */
const scanWhileOffline = Effect.fnUntraced(function* (
  world: World,
  { helper, session }: Door,
  ticket: HeldTicket,
) {
  const { showQr, seeCheckedIn } = yield* openTicket(world, ticket);
  const payload = yield* showQr;

  yield* note(world.ledger, `${helper.name} loses the network during a scan`);
  yield* whileCutOff(
    helper,
    scan(world, helper, {
      event: ticket.event,
      readSession: () => session(ticket.event),
      accessToken: ticket.accessToken,
      payload,
      expected: ["checked in"],
      step: "Scan a ticket while the network drops",
    }),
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

  if (!payment) return yield* reportProblem(world, `${ticket.email} has a ticket and never paid`);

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

  yield* scan(world, helper, {
    event: "conference",
    readSession: () => session("conference"),
    accessToken: fairGoer.accessToken,
    payload,
    expected: ["ticket for another event"],
  });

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

  if (deleted && expired) {
    world.ledger.reached.add("a deleted, an expired and another event's ticket were refused");
  }
}, Effect.scoped);

/** A helper lets the wrong person in, undoes it, and then finds the right one by name because their phone is flat. */
const correctMistake = Effect.fnUntraced(function* (
  world: World,
  { helper, session }: Door,
  ticket: HeldTicket,
) {
  const { event, accessToken, name, email } = ticket;
  const { showQr } = yield* openTicket(world, ticket);
  const payload = yield* showQr;

  const readSession = () => session(event);

  yield* scan(world, helper, {
    event,
    readSession,
    accessToken,
    payload,
    expected: ["checked in"],
  });

  const found = yield* findAtDoor(world, helper, event, name);
  const person = found.find(({ attendeeEmail }) => attendeeEmail === email);
  const ticketId = person?.ticket?._id;

  if (!ticketId) {
    return yield* reportProblem(world, `A helper searched for "${name}" and didn't find them`);
  }

  /** The network drops as they press Undo, and the page sends it again once it is back. */
  yield* whileCutOff(
    helper,
    undoCheckIn(world, helper, ticketId, { event, accessToken, readSession }),
  );
  world.ledger.reached.add("a helper lost the network while undoing a check-in");
  yield* checkInByName(world, helper, ticketId, { event, accessToken, readSession });
  world.ledger.reached.add("a helper undid a check-in and found the person by name");
}, Effect.scoped);

/** The organiser takes a helper's access away in the middle of their shift. */
const removeHelper = Effect.fnUntraced(function* (
  world: World,
  account: StaffAccount,
  ticket: HeldTicket,
) {
  const { event, accessToken } = ticket;
  const page = yield* openBrowserPage(world, `${account.givenName}'s browser`);

  yield* signInAsHelper(world, page, account);
  yield* grantHelperRole(world, world.dashboard, account);

  const helper = yield* openHelper(world, account.givenName, page);
  const { client: organizer } = yield* openHelper(world, "the organiser", world.dashboard);
  const { showQr } = yield* openTicket(world, ticket);
  const payload = yield* showQr;

  /** Their access works at first, so a refusal afterwards is because it was taken away. */
  yield* findAtDoor(world, helper, event, ticket.name);
  yield* attempt(world.ledger, "Remove a helper's access", async () => {
    const { rows } = await organizer.query(api.memberships.listPeople, {});
    const membershipId = rows.find(({ user }) => user.email === account.email)?.membership?._id;

    if (!membershipId) throw unexpectedReply("Remove a helper's access", 0, "no such helper");

    await organizer.mutation(api.memberships.revoke, { membershipId });
  });
  yield* scan(world, helper, {
    event,
    readSession: () => ({ id: undefined, name: null }),
    accessToken,
    payload,
    expected: ["no access to the dashboard"],
  });
  world.ledger.reached.add("a helper's access was removed in the middle of their shift");
}, Effect.scoped);

const openHelpers = Effect.fnUntraced(function* (world: World) {
  const pages: Page[] = [];

  for (const account of world.staff.slice(0, world.sizes.helpers)) {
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
const scanInRealBrowser = Effect.fnUntraced(function* (
  world: World,
  ticket: HeldTicket,
  [whileOffline, beforeReload]: readonly HeldTicket[],
) {
  const cameraFile = path.join(world.directory, "camera.y4m");
  const [account] = world.staff;

  if (!account) return;

  const browser = yield* launchBrowser([
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-video-capture=${cameraFile}`,
  ]).pipe(Effect.orDie);

  const page = yield* openBrowserPage(world, "Helper with a camera", browser, {
    isOnPhone: true,
  });

  const setNetworkDown = yield* Effect.promise(() => controlNetwork(page));

  yield* signInAsHelper(world, page, account);
  yield* carryOn(world)(scanWithCamera(world, page, account.givenName, cameraFile, ticket));

  const door = { page, helper: account.givenName, cameraFile, setNetworkDown };

  if (whileOffline) yield* carryOn(world)(scanWithoutNetwork(world, door, whileOffline));

  if (beforeReload) yield* carryOn(world)(reloadWithoutNetwork(world, door, beforeReload));
}, Effect.scoped);

export const doorsOpen: Scene = {
  name: "Doors open and helpers scan tickets",
  run: Effect.fnUntraced(function* (world) {
    const doors = yield* openHelpers(world);
    const [offlineDoor, problemDoor] = doors;

    if (!offlineDoor || !problemDoor) return;

    const noShows = new Set(world.people.filter(({ noShow }) => noShow).map(({ email }) => email));

    const arriving = (event: EventKey) =>
      shuffledHolders(world, event, `doors ${event}`).filter(
        ({ email }) => !noShows.has(email) && (!isImported(email) || email.includes("listed1@")),
      );

    const expired = world.savedQrs.get("expired")?.ticket.accessToken;

    const [onCamera, noNetwork, beforeReload, offline, mistaken, turnedAway, ...fair] = arriving(
      "fair",
    ).filter(({ accessToken }) => accessToken !== expired);

    const disputed = shuffledHolders(world, "dinner", "doors dinner").find(
      ({ paidCents }) => paidCents !== null,
    );

    const dinner = arriving("dinner").filter((ticket) => ticket !== disputed);
    const conference = arriving("conference");

    const guests = [...fair, ...dinner, ...conference.slice(1)].map((ticket, index): Guest => ({
      ticket,
      manner: MANNERS[index % MANNERS.length] ?? "once",
    }));

    const leaver = world.staff[world.sizes.helpers];

    yield* Effect.all(
      [
        runDoors(world, doors.slice(1), guests),
        leaver && turnedAway
          ? carryOn(world)(removeHelper(world, leaver, turnedAway))
          : Effect.void,
        /** One helper's network fails twice, and nobody else is in their queue. */
        Effect.gen(function* () {
          if (offline) yield* carryOn(world)(scanWhileOffline(world, offlineDoor, offline));

          if (mistaken) yield* carryOn(world)(correctMistake(world, offlineDoor, mistaken));
        }),
        disputed ? carryOn(world)(scanDisputedTicket(world, problemDoor, disputed)) : Effect.void,
        turnedAway ? carryOn(world)(scanWrongCodes(world, problemDoor, turnedAway)) : Effect.void,
        carryOn(world)(registerAtTheDoor(world, problemDoor)),
        carryOn(world)(useSavedCodes(world)),
        onCamera
          ? scanInRealBrowser(
              world,
              onCamera,
              [noNetwork, beforeReload].filter((ticket) => ticket !== undefined),
            )
          : Effect.void,
      ],
      { concurrency: "unbounded", discard: true },
    );

    /** The session changes while people queue. One person comes only later and one only at first, so that mixed-up sessions would show. */
    for (const session of world.events.conference.sessions.slice(1)) {
      yield* Effect.all(
        [
          carryOn(world)(switchSession(world, world.dashboard, "conference", session)),
          runDoors(
            world,
            doors,
            conference.slice(0, -1).map((ticket): Guest => ({ ticket, manner: "once" })),
          ),
        ],
        { concurrency: "unbounded", discard: true },
      );
    }

    yield* checkNow(world, "after the doors", SEAT_RULES);
  }, Effect.scoped),
};

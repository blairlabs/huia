/// <reference types="node" />
import path from "node:path";
import { Clock, Effect, Latch, Queue, Schedule } from "effect";
import type { Page } from "playwright-core";
import { api } from "../../convex/_generated/api.js";
import {
  controlNetwork,
  inBrowser,
  inTab,
  launchBrowser,
  openBrowserPage,
  typeCode,
} from "./browser.ts";
import { MARKUP_NAME } from "./cast.ts";
import type { EventKey, Person } from "./cast.ts";
import { attempt, unexpectedReply } from "./client.ts";
import {
  admit,
  checkInByName,
  eventIdOf,
  findAtDoor,
  openHelper,
  openTicket,
  scan,
  scanWithCamera,
  reloadWithoutNetwork,
  scanWithoutNetwork,
  undoCheckIn,
  watchSession,
} from "./doors.ts";
import type { Helper, ShownSession } from "./doors.ts";
import { causeOf, heldTickets, note, waitingFor } from "./ledger.ts";
import type { HeldTicket } from "./ledger.ts";
import {
  createEvent,
  deleteParticipant,
  exportParticipants,
  exportBadgesAndDoorList,
  grantHelperRole,
  sendCampaign,
  signInAsAdmin,
  signInAsHelper,
  switchSession,
} from "./organizer.ts";
import { randomFor } from "./random.ts";
import { OVERSOLD_RULE, PAYMENT_RULES, SEAT_RULES, SWARM_RULES } from "./rules.ts";
import type { RuleInfo } from "./rules.ts";
import { letPaymentExpire, visit, waitAskedFor } from "./visitor.ts";
import { contestedTasting, questionsChange } from "./organizerChanges.ts";
import { deleteEventDuringPayment } from "./deletedEvent.ts";
import { importDuringRush, importIntoFullFair, isImported } from "./imports.ts";
import {
  deleteAndReturn,
  loseResendAnswer,
  loseWaitlistAnswer,
  registerForTwoEvents,
  saveCode,
  useSavedCodes,
} from "./returns.ts";
import { carryOn, checkNow, openSeats } from "./scenes.ts";
import type { StaffAccount } from "./services.ts";
import { StoryError, readTable, reportProblem, takeMoment, waitFor } from "./world.ts";
import type { Lingering, Scene, World } from "./world.ts";

const setUp: Scene = {
  name: "The organiser creates and publishes four events",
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

const RELOADED: RuleInfo = {
  name: "Someone whose page reloads while they fetch their code can carry on",
  severity: "major",
  experience:
    "A phone reloads the page after a look at the mail app. The code they were sent no longer works, the form is empty and they have to wait for another code.",
};

/** Presses the button for a code once more, soon after an earlier code. Returns what the page says when it refuses. */
const askAgain = (world: World, page: Page, submit: string) =>
  inBrowser(world, "Ask for another code", async () => {
    const codeStep = page.getByRole("button", { name: "Verify email" });
    const refusal = page.getByText(/^Wait .+ before requesting another code$/).first();

    await page.getByRole("button", { name: submit }).click();
    await codeStep.or(refusal).first().waitFor();

    return (await codeStep.isVisible()) ? null : await refusal.innerText();
  });

/** Waits as long as `message` says and asks for a code again. */
const waitForAnotherCode = Effect.fnUntraced(function* (
  world: World,
  page: Page,
  event: EventKey,
  submit: string,
  message: string,
) {
  world.ledger.browserRefusals.shown += 1;
  yield* Effect.sleep(waitAskedFor(message) + 1_000);
  yield* askForCodeInBrowser(world, page, event, submit);
});

/** The phone drops the page while its owner looks for the code, so it loads again. They fill the form in once more. Returns whether they had to ask for another code. */
const reloadAtCode = Effect.fnUntraced(function* (
  world: World,
  page: Page,
  fillInAgain: Effect.Effect<void, StoryError>,
  submit: string,
) {
  const codeStep = page.getByRole("button", { name: "Verify email" });

  const canCarryOn = yield* inBrowser(world, "Reload while waiting for the code", async () => {
    await page.reload();
    await page.waitForLoadState("networkidle");

    return await codeStep.isVisible();
  });

  world.ledger.reached.add("a phone reloaded the page while waiting for the code");

  if (canCarryOn) return false;

  yield* fillInAgain;

  const message = yield* askAgain(world, page, submit);

  if (message === null) return true;

  world.violations.push({
    rule: RELOADED,
    found: `A visitor on a phone filled the form in again and was told: "${message}"`,
  });
  yield* waitForAnotherCode(world, page, "conference", submit, message);

  return true;
});

const WENT_BACK: RuleInfo = {
  name: "Someone who goes back from the payment page can still pay without starting over",
  severity: "major",
  experience:
    "Someone presses Back to check something before paying. What they typed is gone, nothing leads back to the payment, and they need another code.",
};

/** Presses the browser's Back button on the payment page, then does whatever the page asks for to get to it again. */
const goBackAtPayment = Effect.fnUntraced(function* (
  world: World,
  page: Page,
  name: string,
  fillInAgain: Effect.Effect<void, StoryError>,
  submit: string,
) {
  const found = yield* inBrowser(world, "Go back from the payment page", async () => {
    await page.goBack();
    await page.waitForLoadState("networkidle");

    const typedName = page.getByRole("textbox", { name: "Full name" });
    const keptName = (await typedName.isVisible()) && (await typedName.inputValue()) === name;
    const wayBack = page.getByRole("button", { name: /payment/i });

    return {
      keptName,
      hasWayBack: await wayBack
        .or(page.getByRole("link", { name: /payment/i }))
        .first()
        .isVisible(),
    };
  });

  world.ledger.reached.add("someone went back from the payment page");
  yield* fillInAgain;

  const message = yield* askAgain(world, page, submit);

  if ((found.keptName || found.hasWayBack) && message === null) return;

  world.violations.push({
    rule: WENT_BACK,
    found: `A visitor at the dinner pressed Back and found ${found.keptName ? "what they had typed" : "nothing they had typed"} and ${found.hasWayBack ? "a" : "no"} way back to the payment${message === null ? "" : `. They filled the form in again and were told: "${message}"`}`,
  });

  if (message !== null) yield* waitForAnotherCode(world, page, "dinner", submit, message);
});

/** Registers one person through the real pages: the form, the spam check, the emailed code and, for the dinner, the payment page. `formIsOpen` finishes once the form is on screen and partly filled in. The visitor at the conference is on a phone, whose browser loads the page again after they looked up the code in their mail app. The visitor at the dinner presses Back at the payment page before paying. */
const registerInBrowser = Effect.fnUntraced(function* (
  world: World,
  event: EventKey,
  formIsOpen: Effect.Effect<unknown> = Effect.void,
) {
  const { slug, name: eventName } = world.events[event];
  const email = `${event}.browser@example.org`;
  /** This visitor always gets into the fair, so the campaign always has a name to handle that looks like HTML. */
  const name = event === "fair" ? `${MARKUP_NAME} & Sons` : "Bea O'Browser";
  const answers = event === "fair" ? BROWSER_ANSWERS : {};
  const isOnPhone = event === "conference";

  const page = yield* openBrowserPage(world, `Visitor in a browser at the ${event}`, undefined, {
    isOnPhone,
  });

  const fillIn = Effect.fnUntraced(function* (whenOpen: Effect.Effect<unknown>) {
    yield* inBrowser(world, "Open the registration form", async () => {
      await page.goto(`${world.services.appUrl}/events/${slug}`);
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Register" }).first().click();
      await page.getByRole("textbox", { name: "Full name" }).fill(name);
    });
    yield* whenOpen;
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
  });

  const submit = event === "dinner" ? "Continue to payment" : "Complete registration";

  const codes = () =>
    world.inbox.filter(
      ({ to, subject }) => to === email && subject.endsWith(`verification code for ${eventName}`),
    );

  yield* fillIn(formIsOpen);
  yield* askForCodeInBrowser(world, page, event, submit);

  const firstCode = yield* waitFor("The browser visitor's verification email", () => codes()[0]);

  const next = event === "dinner" ? `${world.services.stripeUrl}/checkout/**` : /\/t\/[\w-]+/;

  const enterCode = (code: string) =>
    inBrowser(world, "Enter the emailed code", async () => {
      const full = page.getByText("This event is full").first();

      await typeCode(page, code);

      return await Promise.race([
        page.waitForURL(next).then(() => false),
        full.waitFor().then(() => true),
      ]).catch(async (cause: unknown) => {
        const shown = await page.locator("main").innerText();

        throw new StoryError({
          operation: "enterCode",
          reason: "TimedOut",
          message: `The page still showed: ${shown.replaceAll("\n", " / ")}`,
          cause,
        });
      });
    });

  const newestCode = waitFor("The browser visitor's next verification email", () =>
    codes().length > 1 ? codes().at(-1) : undefined,
  );

  /** If the page kept its place, the first code is still the one to enter. */
  const askedAgain = isOnPhone && (yield* reloadAtCode(world, page, fillIn(Effect.void), submit));

  const code = askedAgain ? yield* newestCode : firstCode;
  let isFull = yield* enterCode(code.subject.slice(0, 6));

  if (event === "dinner" && !isFull) {
    const firstPayment = lastSegment(page.url());

    yield* goBackAtPayment(world, page, name, fillIn(Effect.void), submit);
    isFull = yield* enterCode((yield* newestCode).subject.slice(0, 6));
    yield* note(
      world.ledger,
      `After going back, ${email} reached ${lastSegment(page.url()) === firstPayment ? "the same" : "another"} payment`,
    );
  }

  if (isFull) {
    yield* inBrowser(world, "Join the waitlist in the form", async () => {
      await page.getByRole("button", { name: "Join the waitlist" }).click();
      await page.getByRole("heading", { name: `Thanks, ${name}.` }).waitFor();
    });
    world.ledger.waitlisted.push({ event, email });
    world.ledger.outcomes.set(`${event}-browser`, { event, outcome: "joined the waitlist" });

    return;
  }

  const sessionId = yield* inBrowser(world, "Get a ticket in the form", async () => {
    let checkout: string | undefined;

    if (event === "dinner") {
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

  if (event === "dinner") world.ledger.reached.add("a real browser paid for a ticket");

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

/** People who hold a ticket and are not one of the browser visitors, in an order the seed decides. */
function shuffledHolders(world: World, event: EventKey, purpose: string): HeldTicket[] {
  const holders = heldTickets(world.ledger, event)
    .filter(({ email }) => !email.includes(".browser@"))
    .toSorted((a, b) => a.email.localeCompare(b.email));

  return randomFor(world.seed, purpose).shuffle(holders);
}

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

    yield* Effect.forkScoped(carryOn(world)(deleteEventDuringPayment(world)));
    yield* openSeats(world, "dinner", "an expired payment", expire, Number.POSITIVE_INFINITY);
    yield* openSeats(world, "dinner", "a cancelled payment", cancel, Number.POSITIVE_INFINITY);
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
  const tasting = yield* watchSession(world, helper, "tasting");
  const sessions = { fair, dinner, conference, tasting };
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
      helper.cutDuringNextRequest.pipe(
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

/** A helper lets the wrong person in, undoes it, and then finds the right one by name because their phone is flat. */
const correctMistake = Effect.fnUntraced(function* (
  world: World,
  { helper, session }: Door,
  ticket: HeldTicket,
) {
  const { event, accessToken, name, email } = ticket;
  const { showQr } = yield* openTicket(world, ticket);
  const payload = yield* showQr;

  if (payload === null) {
    return yield* reportProblem(world, `${email} has no QR code before being checked in`);
  }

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
  yield* Effect.all(
    [
      helper.cutDuringNextRequest.pipe(
        Effect.andThen(Effect.sleep("3 seconds")),
        Effect.andThen(helper.restore),
      ),
      undoCheckIn(world, helper, ticketId, { event, accessToken, readSession }),
    ],
    { concurrency: "unbounded", discard: true },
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
  const { event, accessToken, email } = ticket;
  const page = yield* openBrowserPage(world, `${account.givenName}'s browser`);

  yield* signInAsHelper(world, page, account);
  yield* grantHelperRole(world, world.dashboard, account);

  const helper = yield* openHelper(world, account.givenName, page);
  const { client: organizer } = yield* openHelper(world, "the organiser", world.dashboard);
  const { showQr } = yield* openTicket(world, ticket);
  const payload = yield* showQr;

  if (payload === null) {
    return yield* reportProblem(world, `${email} has no QR code before being checked in`);
  }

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

const doorsOpen: Scene = {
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

/** The day in order. To add a scenario, write a `Scene` and put it here. */
export const STORY: readonly Scene[] = [
  setUp,
  swarm,
  cancellations,
  paymentsFallThrough,
  announcements,
  doorsOpen,
];

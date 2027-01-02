import type { ConvexClient } from "convex/browser";
import { Clock, Effect } from "effect";
import { api } from "../../convex/_generated/api.js";
import { LIMITED_CODE, planGuest } from "./cast.ts";
import type { Person } from "./cast.ts";
import { attempt } from "./client.ts";
import { inTab } from "./browser.ts";
import { eventIdOf, openHelper } from "./doors.ts";
import { causeOf, note } from "./ledger.ts";
import { scheduleCampaign } from "./organizer.ts";
import { openPassingEvent } from "./passingEvent.ts";
import { carryOn, openSeats } from "./scenes.ts";
import {
  checkAmount,
  fillInPaidForm,
  letPaymentExpire,
  payForTicket,
  paymentIn,
  fillInFreeForm,
  recordTicket,
  waitInstead,
} from "./visitor.ts";
import type { CheckoutAnswer, PaidForm } from "./visitor.ts";
import { reportProblem, waitFor } from "./world.ts";
import type { World } from "./world.ts";

/** Someone with a filled-in form and a code, one press away from the payment page. */
type Buyer = { readonly person: Person; readonly form: PaidForm };

const getReady = Effect.fnUntraced(function* (
  world: World,
  person: Person,
  submissionKey?: string,
) {
  const buyer: Buyer = { person, form: yield* fillInPaidForm(world, person, submissionKey) };

  return buyer;
});

const getAllReady = (world: World, names: readonly string[]) =>
  Effect.forEach(names, (name) => getReady(world, planGuest(world.seed, "tasting", name)), {
    concurrency: "unbounded",
  });

type AtPayment = Buyer & { readonly sessionId: string };

const atPayment = (buyer: Buyer, answer: CheckoutAnswer): AtPayment[] =>
  answer.kind === "redirect" ? [{ ...buyer, sessionId: paymentIn(answer.url) }] : [];

const pay = (world: World, { person, form, sessionId }: AtPayment, price: number) =>
  payForTicket(world, person, form, sessionId, price).pipe(
    Effect.andThen(
      Effect.sync(() =>
        world.ledger.outcomes.set(person.id, { event: person.event, outcome: "registered" }),
      ),
    ),
  );

/** Five people use a code meant for three, and one of the three then leaves without paying. */
const rushForLimitedCode = Effect.fnUntraced(function* (world: World, buyers: readonly Buyer[]) {
  const { code, maxUses, percent } = LIMITED_CODE;
  const price = world.events.tasting.priceCents * (1 - percent / 100);

  const answers = yield* Effect.forEach(
    buyers,
    (buyer) => Effect.map(buyer.form.checkOut(code), (answer) => ({ buyer, answer })),
    { concurrency: "unbounded" },
  );

  const winners = answers.flatMap(({ buyer, answer }) => atPayment(buyer, answer));

  const refused = answers.flatMap(({ buyer, answer }) => {
    if (answer.kind !== "discount-code-rejected") return [];

    const { message } = answer;

    world.ledger.refusals.push({
      step: "Enter a wrong discount code",
      message,
      cause: causeOf(message),
    });

    return [buyer];
  });

  if (winners.length !== maxUses || refused.length !== buyers.length - maxUses) {
    yield* reportProblem(
      world,
      `${buyers.length} people used a code for ${maxUses} at once: ${winners.length} got the discount and ${refused.length} were told it had run out`,
    );
  }

  world.ledger.reached.add("a discount code ran out in a rush");
  yield* Effect.forEach(winners, ({ person, sessionId }) =>
    checkAmount(world, person, sessionId, price),
  );

  const [leaving, ...paying] = winners;
  const [next, fullPrice] = refused;

  yield* Effect.forEach(paying, (buyer) => pay(world, buyer, price), {
    concurrency: "unbounded",
    discard: true,
  });

  if (!leaving || !next || !fullPrice) return;

  yield* letPaymentExpire(world, {
    person: leaving.person,
    sessionId: leaving.sessionId,
    submissionKey: leaving.form.submissionKey,
  });

  /** The use comes back with the unpaid seat, so the next person who tries the code gets it. */
  const [lucky] = atPayment(next, yield* next.form.checkOut(code));

  if (lucky) yield* pay(world, lucky, price);
  else {
    yield* reportProblem(
      world,
      `${next.person.id} could not use a code that someone else had given back`,
    );
  }

  const [paysInFull] = atPayment(fullPrice, yield* fullPrice.form.checkOut());

  if (paysInFull) yield* pay(world, paysInFull, world.events.tasting.priceCents);
});

const changeEvent = (
  world: World,
  organizer: ConvexClient,
  step: string,
  changes: { readonly capacity?: number; readonly ticketPriceCents?: number },
) =>
  attempt(world.ledger, step, () =>
    organizer.mutation(api.events.edit.update, {
      eventId: eventIdOf(world, "tasting"),
      ...changes,
    }),
  );

const LOWER_CAPACITY = "Lower the capacity below the people registered";

/** Six people press the button at once for the last seats, then the organiser raises the price and closes registrations while the winners pay. */
const contestLastSeats = Effect.fnUntraced(function* (
  world: World,
  organizer: ConvexClient,
  buyers: readonly Buyer[],
  seats: number,
) {
  const { tasting } = world.events;
  const oldPrice = tasting.priceCents;
  const eventId = eventIdOf(world, "tasting");
  const late = yield* getReady(world, planGuest(world.seed, "tasting", "Zoe"));

  const answers = yield* Effect.forEach(
    buyers,
    (buyer) => Effect.map(buyer.form.checkOut(), (answer) => ({ buyer, answer })),
    { concurrency: "unbounded" },
  );

  const winners = answers.flatMap(({ buyer, answer }) => atPayment(buyer, answer));

  if (winners.length !== seats) {
    yield* reportProblem(
      world,
      `${buyers.length} people went for the last ${seats} seats at the tasting and ${winners.length} reached the payment page`,
    );
  }

  yield* Effect.forEach(
    answers,
    ({ buyer, answer }) =>
      answer.kind === "full" ? waitInstead(world, buyer.person, buyer.form) : Effect.void,
    { concurrency: "unbounded", discard: true },
  );
  world.ledger.reached.add("several people paid for the last seats at once");

  const [first, second, ...rest] = winners;

  if (!first || !second) return;

  yield* changeEvent(world, organizer, "Raise the price", { ticketPriceCents: 3_000 });
  tasting.priceCents = 3_000;
  yield* pay(world, first, oldPrice);
  world.ledger.reached.add("the price rose while someone was paying");

  yield* attempt(world.ledger, "Close registrations", () =>
    organizer.mutation(api.events.lifecycle.setStatus, { eventId, from: "open", status: "closed" }),
  );

  /** They held a seat before registrations closed, so they may finish. */
  yield* pay(world, second, oldPrice);
  world.ledger.reached.add("registrations closed while someone was paying");

  yield* late.form.checkOut().pipe(
    Effect.andThen(reportProblem(world, `${late.person.id} could pay after registrations closed`)),
    Effect.catchTag("Refused", () => Effect.void),
  );
  yield* attempt(world.ledger, "Open registrations again", () =>
    organizer.mutation(api.events.lifecycle.setStatus, { eventId, from: "closed", status: "open" }),
  );
  yield* Effect.forEach(rest, (buyer) => pay(world, buyer, oldPrice), {
    concurrency: "unbounded",
    discard: true,
  });

  const lateAnswer = yield* late.form.checkOut();

  if (lateAnswer.kind === "full") yield* waitInstead(world, late.person, late.form);
  else yield* reportProblem(world, `${late.person.id} got a seat at a full event`);
});

/** A small paid event where everything is contested, while the organiser keeps changing it. */
export const contestedTasting = Effect.fn("contestedTasting")(function* (world: World) {
  const { tasting } = world.events;
  const { client: organizer } = yield* openHelper(world, "the organiser", world.dashboard);
  const latecomers = ["Moana", "Noah", "Olive", "Pita", "Quinn", "Rua"];

  const codeUsers = yield* getAllReady(world, ["Ada", "Beau", "Cleo", "Duke", "Etta"]);

  yield* carryOn(world)(rushForLimitedCode(world, codeUsers));

  const capacity = tasting.capacity ?? 0;
  const taken = world.ledger.tickets.filter(({ event }) => event === "tasting").length;
  const buyers = yield* getAllReady(world, latecomers);

  yield* carryOn(world)(contestLastSeats(world, organizer, buyers, capacity - taken));

  yield* changeEvent(world, organizer, LOWER_CAPACITY, { capacity: 2 }).pipe(
    Effect.andThen(
      reportProblem(world, `The tasting now has 2 seats and ${capacity} people in them`),
    ),
    Effect.catchTag("Refused", () => Effect.void),
    carryOn(world),
  );

  const addSeats = changeEvent(world, organizer, "Raise the capacity", {
    capacity: capacity + 2,
  }).pipe(
    Effect.tap(() =>
      Effect.sync(() => {
        tasting.capacity = capacity + 2;
      }),
    ),
  );

  const guests = [...latecomers, "Zoe"].map((name) => planGuest(world.seed, "tasting", name));

  yield* openSeats(
    world,
    "tasting",
    "the organiser adding seats",
    carryOn(world)(addSeats),
    Number.POSITIVE_INFINITY,
    guests,
  );
  yield* note(world.ledger, "The tasting is full again");
}, Effect.scoped);

/** A required question appears while someone fills in the form, and disappears again while someone else has already answered it. */
export const questionsChange = Effect.fn("questionsChange")(function* (world: World) {
  const { client: organizer } = yield* openHelper(world, "the organiser", world.dashboard);
  const eventId = eventIdOf(world, "conference");

  const register = Effect.fnUntraced(function* (name: string) {
    const person = planGuest(world.seed, "conference", name);

    return { person, form: yield* fillInFreeForm(world, person) };
  });

  const early = yield* register("Sela");

  const fieldId = yield* attempt(world.ledger, "Add a question", () =>
    organizer.mutation(api.participantFields.create, {
      eventId,
      label: "T-shirt size",
      type: "text",
      required: true,
    }),
  );

  const unanswered = yield* early.form.submit(early.form.page).pipe(
    Effect.map(({ kind }) => kind),
    Effect.catchTag("Refused", () => Effect.succeed("refused" as const)),
  );

  if (unanswered !== "refused") {
    yield* reportProblem(
      world,
      `${early.person.id} left a required question empty and got: ${unanswered}`,
    );
  }

  /** The question shows up on their page by itself, and the same code still works. */
  const withQuestion = yield* waitFor("The new question on a page that was already open", () => {
    const page = early.form.readPage();

    return page?.fields.some(({ _id }) => _id === fieldId) ? page : undefined;
  });

  const answered = yield* early.form.submit(withQuestion);

  if (answered.kind === "registered") {
    recordTicket(world, withQuestion, early.person, answered.accessToken, null);
  } else if (unanswered === "refused") {
    yield* reportProblem(
      world,
      `${early.person.id} answered the new question and got: ${answered.kind}`,
    );
  }

  const late = yield* register("Vai");

  yield* attempt(world.ledger, "Remove a question", () =>
    organizer.mutation(api.participantFields.archive, { fieldId }),
  );

  const outdated = yield* late.form.submit(late.form.page);

  if (outdated.kind === "registered") {
    /** The organiser no longer asks the question, so nobody expects to find its answer. */
    recordTicket(world, early.form.page, late.person, outdated.accessToken, null);
  } else {
    yield* reportProblem(
      world,
      `${late.person.id} answered a question that was then removed and got: ${outdated.kind}`,
    );
  }

  world.ledger.reached.add("a question was added while someone filled in the form");
}, Effect.scoped);

/** The day and time in New Zealand, where the organisation is, at `instant`, as `2026-12-31T19:00`. */
const atHome = (instant: number) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Pacific/Auckland",
    dateStyle: "short",
    timeStyle: "short",
  })
    .format(instant)
    .replace(" ", "T");

/** During the rush, the organiser schedules a reminder for the one volunteer at tonight's briefing, by the organisation's clock. */
export const scheduleReminder = Effect.fn("scheduleReminder")(function* (world: World) {
  const { client: organizer } = yield* openHelper(world, "the organiser", world.dashboard);
  const briefing = { name: "Volunteer briefing", slug: "volunteer-briefing" };
  const { here } = yield* openPassingEvent(world, organizer, briefing, {});
  const volunteer = planGuest(world.seed, "tasting", "Volunteer");
  const form = yield* fillInFreeForm(here, volunteer);
  const answer = yield* form.submit(form.page);

  if (answer.kind !== "registered") {
    return yield* reportProblem(world, `${volunteer.id} could not register: ${answer.kind}`);
  }

  /** The next whole minute that is more than a minute away, so that the form can be filled in before it. */
  const dueAt = Math.ceil(((yield* Clock.currentTimeMillis) + 75_000) / 60_000) * 60_000;
  const sendAt = atHome(dueAt);
  const subject = "Tonight's volunteer briefing";

  const said = yield* inTab(world, (tab) =>
    scheduleCampaign(here, tab, "tasting", { subject, text: "See you at six.", sendAt }),
  );

  world.ledger.scheduledCampaigns.push({ subject, dueAt, to: volunteer.email });

  const hours = Number(sendAt.slice(11, 13));

  if (!said.includes(`${hours % 12 || 12}:${sendAt.slice(14)}`)) {
    yield* reportProblem(world, `An email scheduled for ${sendAt} in New Zealand says "${said}"`);
  }

  world.ledger.reached.add("the organiser scheduled a reminder during the rush");
}, Effect.scoped);

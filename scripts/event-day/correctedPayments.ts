import { randomUUID } from "node:crypto";
import type { ConvexClient } from "convex/browser";
import { Effect } from "effect";
import { api } from "../../convex/_generated/api.js";
import { planGuest } from "./cast.ts";
import type { Person } from "./cast.ts";
import { attempt, openTab, subscribe } from "./client.ts";
import { readStripe } from "./finalState.ts";
import { openHelper } from "./doors.ts";
import { note } from "./ledger.ts";
import { openPassingEvent } from "./passingEvent.ts";
import type { RuleInfo } from "./rules.ts";
import { carryOn } from "./scenes.ts";
import type { StripeTrouble } from "./stripeLine.ts";
import {
  fillInPaidForm,
  isPaid,
  onPhone,
  payOnOldPage,
  paymentIn,
  recordTicket,
} from "./visitor.ts";
import type { CheckoutAnswer, PaidForm } from "./visitor.ts";
import { readTable, reportProblem, waitFor } from "./world.ts";
import type { World } from "./world.ts";

const CHARGED_ONCE: RuleInfo = {
  name: "Someone who corrects their details at payment is charged once and gets one ticket",
  severity: "critical",
  experience:
    "Someone spots a typo, goes back to correct it and ends up paying twice, or pays and has no ticket.",
};

/** One person who corrects the form while its first payment page is still open in another tab, and pays there too. */
type Correction = {
  readonly who: string;
  readonly corrects: "name" | "email";
  /** Whether the corrected form is in the tab that opened the first payment page, or in a new one. */
  readonly tab: "same" | "new";
  /** When they pay on the first page, compared with sending the correction. */
  readonly paysFirstPage: "before" | "during" | "after" | "with the new page" | "last";
  readonly stripe?: StripeTrouble;
};

/** On an event that allows several registrations per email, only the tab shows that a corrected form is not a second purchase. */
const CORRECTIONS_WHERE_SEVERAL_ARE_ALLOWED: readonly Correction[] = [
  { who: "Nell", corrects: "name", tab: "same", paysFirstPage: "before" },
  { who: "Omar", corrects: "name", tab: "same", paysFirstPage: "during" },
  { who: "Pele", corrects: "name", tab: "same", paysFirstPage: "after" },
  { who: "Reka", corrects: "email", tab: "same", paysFirstPage: "last" },
];

const CORRECTIONS: readonly Correction[] = [
  { who: "Ari", corrects: "email", tab: "same", paysFirstPage: "before" },
  { who: "Bram", corrects: "email", tab: "same", paysFirstPage: "during" },
  { who: "Cora", corrects: "email", tab: "same", paysFirstPage: "after" },
  { who: "Dara", corrects: "email", tab: "same", paysFirstPage: "with the new page" },
  { who: "Eli", corrects: "email", tab: "same", paysFirstPage: "last" },
  { who: "Finn", corrects: "name", tab: "same", paysFirstPage: "during" },
  { who: "Gita", corrects: "name", tab: "same", paysFirstPage: "last" },
  { who: "Hugo", corrects: "name", tab: "new", paysFirstPage: "during" },
  { who: "Ines", corrects: "name", tab: "new", paysFirstPage: "last" },
  { who: "Jude", corrects: "email", tab: "same", paysFirstPage: "during", stripe: "slow" },
  { who: "Kora", corrects: "name", tab: "new", paysFirstPage: "during", stripe: "slow" },
  { who: "Lulu", corrects: "email", tab: "same", paysFirstPage: "during", stripe: "down" },
  { who: "Milo", corrects: "name", tab: "new", paysFirstPage: "last", stripe: "down" },
  { who: "Suri", corrects: "email", tab: "new", paysFirstPage: "before" },
];

/** Someone's form and the payment it led to. */
type Attempt = { readonly person: Person; readonly form: PaidForm; readonly sessionId: string };

const attemptFrom = (person: Person, form: PaidForm, answer: CheckoutAnswer): Attempt[] => {
  if (answer.kind !== "redirect") return [];

  /** Someone whose first payment went through is shown its result instead of another payment page. */
  const paid = new URL(answer.url).searchParams.get("cs");

  return [{ person, form, sessionId: paid ?? paymentIn(answer.url) }];
};

/**
 * Follows a payment that Stripe took to its end, on the "payment successful" page.
 *
 * @returns Whether it bought a ticket.
 */
const followPayment = Effect.fnUntraced(function* (
  world: World,
  { person, form, sessionId }: Attempt,
) {
  const { priceCents } = world.events[person.event];
  const client = yield* openTab(world);

  world.ledger.payments.push({
    event: person.event,
    email: person.email,
    sessionId,
    cents: priceCents,
  });

  const latest = yield* subscribe(world, client, api.checkouts.lifecycle.statusBySession, {
    stripeSessionId: sessionId,
  });

  if ((yield* waitFor("The payment result page", latest)).status === "pending") {
    yield* attempt(world.ledger, "Check the payment with Stripe", () =>
      client.action(api.checkouts.actions.reconcilePayment, { stripeSessionId: sessionId }),
    );
  }

  const end = yield* waitFor(`The end of ${person.id}'s payment`, () => {
    const status = latest();

    return status === undefined || status.status === "pending" ? undefined : status;
  }).pipe(Effect.orElseSucceed(() => null));

  if (end?.status !== "completed" || end.accessToken === undefined) return false;

  recordTicket(world, form.page, person, end.accessToken, priceCents);

  return true;
}, Effect.scoped);

const PAID: Record<Correction["paysFirstPage"], string> = {
  before: "before sending the correction",
  during: "while the correction was on its way",
  after: "once the new page was open",
  "with the new page": "at the same moment as on the new one",
  last: "after paying on the new one",
};

const correct = Effect.fnUntraced(function* (
  world: World,
  event: "workshop" | "tasting",
  correction: Correction,
) {
  const { who, corrects, tab, paysFirstPage, stripe } = correction;
  const person = planGuest(world.seed, event, who);
  const key = randomUUID();
  const form = yield* fillInPaidForm(world, person, key);
  const [first] = attemptFrom(person, form, yield* form.checkOut());

  if (!first) return yield* reportProblem(world, `${person.id} never reached the payment page`);

  const newEmail = `${event}.${who.toLowerCase()}.corrected@example.org`;

  const corrected: Person =
    corrects === "email"
      ? { ...person, email: newEmail, typesEmailAs: newEmail }
      : { ...onPhone(world, person), name: `${who} Corrected` };

  const newForm = yield* fillInPaidForm(world, corrected, tab === "same" ? key : randomUUID());
  const { stripeTrouble } = world.services;

  if (stripe) {
    stripeTrouble.set(first.sessionId, stripe);
    stripeTrouble.set(corrected.email, stripe);
  }

  const stripeRecovers = Effect.sync(() => {
    stripeTrouble.delete(first.sessionId);
    stripeTrouble.delete(corrected.email);
  });

  /** A refusal leaves them with the first payment page. */
  const send = newForm
    .checkOut()
    .pipe(Effect.catchTag("Refused", () => Effect.succeed<CheckoutAnswer | null>(null)));

  const payFirst = payOnOldPage(world, first.sessionId);

  if (paysFirstPage === "before") yield* payFirst;

  const [firstAnswer] = yield* Effect.all(
    [
      send,
      /** A slow Stripe leaves them time to pay while the correction is still on its way. */
      paysFirstPage === "during"
        ? Effect.delay(payFirst, stripe === "slow" ? 2_000 : 150)
        : Effect.void,
    ],
    { concurrency: "unbounded" },
  );

  yield* stripeRecovers;

  const answer = firstAnswer ?? (stripe === "down" ? yield* send : null);

  const second = answer
    ? attemptFrom(corrected, newForm, answer).filter(
        ({ sessionId }) => sessionId !== first.sessionId,
      )
    : [];

  const paySecond = Effect.forEach(second, ({ sessionId }) => payOnOldPage(world, sessionId));

  if (paysFirstPage === "after") yield* payFirst;

  if (paysFirstPage === "with the new page") {
    yield* Effect.all([payFirst, paySecond], { concurrency: "unbounded", discard: true });
  } else yield* paySecond;

  if (paysFirstPage === "last") yield* payFirst;

  const charged = yield* Effect.filter([first, ...second], ({ sessionId }) =>
    isPaid(world, sessionId),
  );

  const bought = yield* Effect.filter(charged, (payment) => followPayment(world, payment), {
    concurrency: "unbounded",
  });

  if (bought.length > 0) {
    world.ledger.outcomes.set(person.id, { event, outcome: "registered" });
  }

  const place = tab === "same" ? "the same tab" : "a new tab";
  const trouble = stripe ? ` while Stripe was ${stripe}` : "";
  const story = `${person.email} corrected their ${corrects} in ${place}${trouble}, and paid on the first payment page ${PAID[paysFirstPage]}`;

  const ending = `${charged.length} charges, ${bought.length} tickets and ${charged.length - bought.length} payments that bought nothing`;

  yield* note(world.ledger, `${story}: ${ending}`);

  /** Nothing links a new tab to an earlier payment that has finished, except the email address. */
  const isSecondPurchase = tab === "new" && corrects === "email" && paysFirstPage === "before";

  if (!isSecondPurchase && (charged.length !== 1 || bought.length !== 1)) {
    world.violations.push({
      rule: CHARGED_ONCE,
      found: `${story}. It ended with ${ending}`,
    });
  }
}, Effect.scoped);

const PAID_FOR_NOTHING: RuleInfo = {
  name: "Someone who corrects their details while holding the last seat never pays for nothing",
  severity: "critical",
  experience:
    "Someone corrects a typo, loses their seat to someone else and has paid all the same.",
};

/** When Stripe's message that the first payment page was closed reaches Huia, counted from the moment it closed. `null` is before Stripe answers Huia itself. */
const CLOSED_MESSAGE_AFTER_MS = [null, 0, 50, 150, 400, 3_000] as const;

/** Presses the button again and again until a seat comes free or `isOver`, as someone who wants the last seat does. */
const waitForSeat = Effect.fnUntraced(function* (form: PaidForm, isOver: () => boolean) {
  while (!isOver()) {
    const answer = yield* form.checkOut();

    if (answer.kind === "redirect") return paymentIn(answer.url);

    yield* Effect.sleep("50 millis");
  }

  return undefined;
});

/** Someone holds the only seat of an event and corrects their name, while someone else keeps trying to get it. Returns whether the seat went to the other person. */
const correctOnLastSeat = Effect.fnUntraced(function* (
  world: World,
  organizer: ConvexClient,
  delay: number | null,
  paysFirstPage: boolean,
) {
  const label = `${delay ?? "first"}${paysFirstPage ? "-paid" : ""}`;

  const { eventId, here } = yield* openPassingEvent(
    world,
    organizer,
    { name: `Private lesson ${label}`, slug: `private-lesson-${label}` },
    { capacity: 1, ticketPriceCents: 4_000 },
  );

  const person = planGuest(world.seed, "tasting", `Holder${label}`);
  const key = randomUUID();
  const form = yield* fillInPaidForm(here, person, key);
  const [first] = attemptFrom(person, form, yield* form.checkOut());

  if (!first) return yield* reportProblem(world, `${person.id} never reached the payment page`);

  const corrected = { ...onPhone(world, person), name: "Holder Corrected" };
  const newForm = yield* fillInPaidForm(here, corrected, key);
  const other = planGuest(world.seed, "tasting", `Other${label}`);
  const otherForm = yield* fillInPaidForm(here, other);

  if (delay !== null) world.services.webhookDelays.set(first.sessionId, delay);

  const isOver = { current: false };

  const [answer, otherSession] = yield* Effect.all(
    [
      Effect.andThen(Effect.sleep("300 millis"), newForm.checkOut()).pipe(
        Effect.catchTag("Refused", () => Effect.succeed<CheckoutAnswer | null>(null)),
        Effect.tap(() => Effect.sleep("500 millis")),
        Effect.ensuring(
          Effect.sync(() => {
            isOver.current = true;
          }),
        ),
      ),
      waitForSeat(otherForm, () => isOver.current),
      paysFirstPage
        ? Effect.delay(payOnOldPage(world, first.sessionId), "400 millis")
        : Effect.void,
    ],
    { concurrency: "unbounded" },
  );

  const attempts = [
    first,
    ...(answer ? attemptFrom(corrected, newForm, answer) : []),
    ...(otherSession === undefined
      ? []
      : [{ person: other, form: otherForm, sessionId: otherSession }]),
  ].filter(
    ({ sessionId }, index, all) => all.findIndex((one) => one.sessionId === sessionId) === index,
  );

  /** Whoever reached a payment page pays on it, and the first page gets one more try. */
  yield* Effect.forEach(attempts.toReversed(), ({ sessionId }) => payOnOldPage(world, sessionId), {
    discard: true,
  });

  /** Held-back messages have all arrived by then. */
  yield* Effect.sleep((delay ?? 0) + 1_000);

  const charged = yield* Effect.filter(attempts, ({ sessionId }) => isPaid(world, sessionId));

  const bought = yield* Effect.filter(charged, (payment) => followPayment(here, payment), {
    concurrency: "unbounded",
  });

  const refunded = (yield* readStripe(world)).filter(
    ({ sessionId, paidCents, refundedCents }) =>
      charged.some((payment) => payment.sessionId === sessionId) && refundedCents === paidCents,
  );

  const tickets = (yield* readTable(world.services, "registrations")).filter(
    (row) => row.eventId === eventId,
  ).length;

  const story = `Someone corrected their name while holding the only seat, and Stripe's message came ${delay === null ? "before its answer" : `${delay} ms after it`}${paysFirstPage ? ", with a payment on the first page meanwhile" : ""}`;

  const ending = `${charged.length} payments, ${bought.length} shown a ticket, ${refunded.length} refunds, ${tickets} registrations for 1 seat`;

  yield* note(
    world.ledger,
    `${story}: the seat ${otherSession === undefined ? "was kept" : "was lost"}; ${ending}`,
  );

  if (charged.length !== bought.length + refunded.length || tickets !== 1 || bought.length !== 1) {
    world.violations.push({ rule: PAID_FOR_NOTHING, found: `${story}. It ended with ${ending}` });
  }
}, Effect.scoped);

/** People correct their details while the first payment page is still open, and pay on it at every moment they could, some while Stripe is slow or out of reach. */
export const correctAtPayment = Effect.fn("correctAtPayment")(function* (world: World) {
  const { client: organizer } = yield* openHelper(world, "the organiser", world.dashboard);

  const { here: severalAllowed } = yield* openPassingEvent(
    world,
    organizer,
    { name: "Candle making", slug: "candle-making" },
    { allowMultipleRegistrationsPerEmail: true, ticketPriceCents: 2_500 },
  );

  const all = { concurrency: "unbounded", discard: true } as const;

  yield* Effect.all(
    [
      Effect.forEach(CORRECTIONS, (one) => carryOn(world)(correct(world, "workshop", one)), all),
      Effect.forEach(
        CORRECTIONS_WHERE_SEVERAL_ARE_ALLOWED,
        (one) => carryOn(world)(correct(severalAllowed, "tasting", one)),
        all,
      ),
      Effect.forEach(
        CLOSED_MESSAGE_AFTER_MS.flatMap((delay) =>
          [false, true].map((paysFirstPage) => ({ delay, paysFirstPage })),
        ),
        ({ delay, paysFirstPage }) =>
          carryOn(world)(correctOnLastSeat(world, organizer, delay, paysFirstPage)),
        all,
      ),
    ],
    all,
  );
  world.ledger.reached.add("people corrected their details with the payment page open");
}, Effect.scoped);

import { randomUUID } from "node:crypto";
import { Effect } from "effect";
import { api } from "../../convex/_generated/api.js";
import type { Person } from "./cast.ts";
import { attempt, openTab, subscribe } from "./client.ts";
import { note } from "./ledger.ts";
import type { Outcome } from "./ledger.ts";
import { randomFor } from "./random.ts";
import type { RuleInfo } from "./rules.ts";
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
import { waitFor } from "./world.ts";
import type { World } from "./world.ts";

const CHARGED_ONCE: RuleInfo = {
  name: "Someone who corrects their details at payment is charged once and gets one ticket",
  severity: "critical",
  experience:
    "Someone spots a typo, goes back to correct it and ends up paying twice, or pays and has no ticket.",
};

/** How someone at the dinner corrects the form while its first payment page is still open, and when they pay on that page too. */
type Correction = {
  readonly corrects: "name" | "email";
  /** Whether the corrected form is in the tab that opened the first payment page, or in a new one. */
  readonly tab: "same" | "new";
  /** When they pay on the first page, compared with sending the correction. */
  readonly paysFirstPage: "before" | "during" | "after" | "with the new page" | "last";
  readonly stripe: StripeTrouble | "fine";
  /** When Stripe's message that the first page was closed reaches Huia, counted from the moment it closed. `null` is before Stripe answers Huia itself. */
  readonly closedMessageAfterMs: number | null;
};

/** Deals out one person's correction from the seed, so that a run covers a few of the ways and another seed covers others. */
function planCorrection(world: World, person: Person): Correction {
  const random = randomFor(world.seed, `${person.id} corrects`);

  return {
    corrects: random.pick(["name", "email"] as const),
    tab: random.pick(["same", "same", "new"] as const),
    paysFirstPage: random.pick(["before", "during", "after", "with the new page", "last"] as const),
    stripe: random.pick(["fine", "fine", "fine", "slow", "down"] as const),
    closedMessageAfterMs: random.chance(0.5) ? random.pick([0, 50, 150, 400, 3_000]) : null,
  };
}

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
 * @returns Whether it bought a ticket, or fails with `Refused` or `Broken` when asking Stripe about it fails.
 */
const followPayment = Effect.fnUntraced(function* (
  world: World,
  { person, form, sessionId }: Attempt,
  cents: number,
) {
  const client = yield* openTab(world);

  world.ledger.payments.push({ event: person.event, email: person.email, sessionId, cents });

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

  recordTicket(world, form.page, person, end.accessToken, cents);

  return true;
}, Effect.scoped);

const PAID: Record<Correction["paysFirstPage"], string> = {
  before: "before sending the correction",
  during: "while the correction was on its way",
  after: "once the new page was open",
  "with the new page": "at the same moment as on the new one",
  last: "after paying on the new one",
};

/**
 * Someone at the dinner's payment page spots a mistake, corrects the form and pays, and pays on the first page too at a moment the seed decides.
 *
 * @returns How their visit ended, or fails with `Refused`, `Broken` or `StoryError` when a step that should work doesn't.
 */
export const correctAtPayment = Effect.fn("correctAtPayment")(function* (
  world: World,
  person: Person,
  form: PaidForm,
  firstSession: string,
  price: number,
) {
  const correction = planCorrection(world, person);
  const { corrects, tab, paysFirstPage, stripe, closedMessageAfterMs } = correction;
  const first: Attempt = { person, form, sessionId: firstSession };
  const newEmail = `${person.id}.corrected@example.org`;

  const corrected: Person =
    corrects === "email"
      ? { ...person, email: newEmail, typesEmailAs: newEmail }
      : { ...onPhone(world, person), name: `${person.name} Corrected` };

  const key = tab === "same" ? form.submissionKey : randomUUID();
  const newForm = yield* fillInPaidForm(world, corrected, key);
  const { stripeTrouble, webhookDelays } = world.services;

  if (closedMessageAfterMs !== null) webhookDelays.set(firstSession, closedMessageAfterMs);

  if (stripe !== "fine") {
    stripeTrouble.set(firstSession, stripe);
    stripeTrouble.set(corrected.email, stripe);
  }

  const stripeRecovers = Effect.sync(() => {
    stripeTrouble.delete(firstSession);
    stripeTrouble.delete(corrected.email);
  });

  /** A refusal leaves them with the first payment page. */
  const send = newForm
    .checkOut()
    .pipe(Effect.catchTag("Refused", () => Effect.succeed<CheckoutAnswer | null>(null)));

  const payFirst = payOnOldPage(world, firstSession);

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
    ? attemptFrom(corrected, newForm, answer).filter(({ sessionId }) => sessionId !== firstSession)
    : [];

  const paySecond = Effect.forEach(second, ({ sessionId }) => payOnOldPage(world, sessionId));

  if (paysFirstPage === "after") yield* payFirst;

  if (paysFirstPage === "with the new page") {
    yield* Effect.all([payFirst, paySecond], { concurrency: "unbounded", discard: true });
  } else yield* paySecond;

  if (paysFirstPage === "last") yield* payFirst;

  /** Held-back messages have all arrived by then. */
  yield* Effect.sleep((closedMessageAfterMs ?? 0) + 1_000);

  const charged = yield* Effect.filter([first, ...second], ({ sessionId }) =>
    isPaid(world, sessionId),
  );

  const bought = yield* Effect.filter(charged, (payment) => followPayment(world, payment, price), {
    concurrency: "unbounded",
  });

  const place = tab === "same" ? "the same tab" : "a new tab";
  const trouble = stripe === "fine" ? "" : ` while Stripe was ${stripe}`;
  const story = `${person.email} corrected their ${corrects} in ${place}${trouble}, and paid on the first payment page ${PAID[paysFirstPage]}`;

  const ending = `${charged.length} charges, ${bought.length} tickets and ${charged.length - bought.length} payments that bought nothing`;

  yield* note(world.ledger, `${story}: ${ending}`);
  world.ledger.reached.add("people corrected their details with the payment page open");

  /** Nothing links a new tab to an earlier payment that has finished, except the email address. */
  const isSecondPurchase = tab === "new" && corrects === "email" && paysFirstPage === "before";

  if (!isSecondPurchase && (charged.length !== 1 || bought.length !== 1)) {
    world.violations.push({ rule: CHARGED_ONCE, found: `${story}. It ended with ${ending}` });
  }

  const outcome: Outcome = bought.length > 0 ? "registered" : "stopped by an error";

  return outcome;
}, Effect.scoped);

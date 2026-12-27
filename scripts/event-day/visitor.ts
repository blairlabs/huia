/// <reference types="node" />
import { createHmac, randomUUID } from "node:crypto";
import type { ConvexClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import { Clock, Effect, Schema } from "effect";
import type { Scope } from "effect";
import { api } from "../../convex/_generated/api.js";
import { STRIPE_API_VERSION } from "../../convex/lib/stripeApiVersion.ts";
import type { ParticipantAnswerInput } from "../../shared/participant-answers.ts";
import {
  STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET,
  STRIPE_EMULATOR_SECRET_KEY,
} from "../emulators/stripe/config.ts";
import { DISCOUNT_CODES, dinnerPriceFor } from "./cast.ts";
import type { Person } from "./cast.ts";
import { attempt, openTab, requestCode, subscribe, unexpectedReply } from "./client.ts";
import type { Broken, Refused } from "./client.ts";
import { causeOf, heldTickets, note } from "./ledger.ts";
import type { Outcome } from "./ledger.ts";
import { reportProblem, waitFor } from "./world.ts";
import type { StoryError, World } from "./world.ts";

type PublicEvent = NonNullable<FunctionReturnType<typeof api.events.queries.getPublic>>;

/** How long a webhook the simulation holds back arrives after the payment. */
const LATE_WEBHOOK_MS = 8_000;

const WRONG_DISCOUNT_CODE = "NOTAREALCODE";

/** Finds the ticket link in a confirmation email. */
export function ticketTokenIn(html: string): string | undefined {
  return /\/t\/([\w-]+)/.exec(html)?.[1];
}

/** Subject of the email that confirms a registration. */
export const confirmationSubject = (eventName: string) => `You're registered for ${eventName}`;

/** Subject of the email that tells someone on the waitlist about a freed spot. */
export const spotOpenedSubject = (eventName: string) => `A spot has opened for ${eventName}`;

const openEventPage = Effect.fnUntraced(function* (
  world: World,
  person: Person,
  submissionKey?: string,
) {
  const client = yield* openTab(world);
  const { slug } = world.events[person.event];

  const latest = yield* subscribe(world, client, api.events.queries.getPublic, {
    eventSlug: slug,
    submissionKey,
  });

  const page = yield* waitFor(`Loading /events/${slug}`, () => latest() ?? undefined);

  return { client, page };
});

function answerQuestions(
  page: PublicEvent,
  person: Person,
): Record<string, ParticipantAnswerInput> {
  return Object.fromEntries(
    page.fields.map((field, index): [fieldId: string, answer: ParticipantAnswerInput] => {
      const [option] = field.options;

      if (field.type === "checkbox") return [field._id, true];

      if (field.type === "select" && option)
        return [field._id, { optionId: option.id, label: option.label }];

      return [field._id, `${person.name}'s answer ${index + 1}`];
    }),
  );
}

type Verification = { readonly verificationCode: string; readonly verificationRequest: string };

/** Reads how long a refusal such as "Wait 42 seconds before requesting another code" asks for, or `null` when it names no time. */
function waitAskedFor(message: string): number | null {
  const seconds = /Wait (\d+) seconds?/.exec(message)?.[1];

  return seconds === undefined ? null : (Number(seconds) + 1) * 1000;
}

/**
 * Gets a verification code by email, waiting and trying again when told to, as often as this person has patience for.
 *
 * @returns The code, or `undefined` once they give up.
 */
const verifyEmail = Effect.fnUntraced(function* (world: World, person: Person) {
  const { name, slug } = world.events[person.event];

  for (const pause of [...person.retryAfterMs, null]) {
    const alreadyRead = world.inbox.length;

    const answer = yield* requestCode(world, {
      eventSlug: slug,
      email: person.email,
      address: person.address,
    }).pipe(
      Effect.map((verificationRequest) => ({ verificationRequest })),
      Effect.catchTags({
        Refused: ({ message }) => Effect.succeed({ waitMs: waitAskedFor(message) }),
        /** The form says to wait and try again, so they do, but a server error is still a problem. */
        Broken: ({ message }) =>
          Effect.as(reportProblem(world, `${person.id}: ${message}`), { waitMs: null }),
      }),
    );

    if ("verificationRequest" in answer) {
      const email = yield* waitFor(`The verification email to ${person.id}`, () =>
        world.inbox
          .slice(alreadyRead)
          .findLast(
            ({ to, subject }) =>
              to === person.email && subject.endsWith(`is your verification code for ${name}`),
          ),
      );

      return {
        verificationRequest: answer.verificationRequest,
        verificationCode: email.subject.slice(0, 6),
      };
    }

    if (pause !== null) yield* Effect.sleep(answer.waitMs ?? pause);
  }

  return undefined;
});

const joinWaitlist = Effect.fnUntraced(function* (
  world: World,
  client: ConvexClient,
  person: Person,
  verification: Verification,
) {
  const joined = yield* attempt(world.ledger, "Join the waitlist", () =>
    client.action(api.waitlist.join, {
      eventSlug: world.events[person.event].slug,
      name: person.name,
      email: person.email,
      ...verification,
    }),
  );

  if (joined.kind !== "joined") {
    return yield* reportProblem(world, `${person.id} could not join the waitlist: ${joined.kind}`);
  }

  world.ledger.waitlisted.push({ event: person.event, email: person.email });
});

/** Records that someone was told they have a ticket. Being told twice about one ticket is not two tickets. */
function recordTicket(world: World, person: Person, accessToken: string, paidCents: number | null) {
  const known = world.ledger.tickets.some((ticket) => ticket.accessToken === accessToken);

  if (!known) {
    world.ledger.tickets.push({
      event: person.event,
      email: person.email,
      accessToken,
      paidCents,
    });
  }
}

const mistype = (code: string) => (code === "000000" ? "111111" : "000000");

const registerFree = Effect.fnUntraced(function* (
  world: World,
  client: ConvexClient,
  page: PublicEvent,
  person: Person,
  verification: Verification,
) {
  const submit = (verificationCode: string) =>
    attempt(world.ledger, "Register", () =>
      client.action(api.registrations.register, {
        eventSlug: page.event.slug,
        attendeeName: person.name,
        attendeeEmail: person.email,
        answers: answerQuestions(page, person),
        verificationRequest: verification.verificationRequest,
        verificationCode,
      }),
    );

  if (person.habit === "mistypes-code") {
    const rejected = yield* submit(mistype(verification.verificationCode));

    if (rejected.kind === "code-rejected") {
      world.ledger.refusals.push({
        step: "Enter a wrong verification code",
        message: rejected.message,
        cause: causeOf(rejected.message),
      });
    } else {
      yield* reportProblem(world, `${person.id} got in with a wrong code: ${rejected.kind}`);
    }
  }

  const clicks = person.habit === "double-clicks" ? 2 : 1;

  const answers = yield* Effect.all(
    Array.from({ length: clicks }, () => submit(verification.verificationCode)),
    { concurrency: "unbounded" },
  );

  /** The page reloaded before the answer arrived, so the browser sends the same form again. */
  if (person.habit === "retries") answers.push(yield* submit(verification.verificationCode));

  for (const answer of answers) {
    if (answer.kind === "registered") recordTicket(world, person, answer.accessToken, null);
  }

  const [first] = answers;

  if (first && answers.some(({ kind }) => kind !== first.kind)) {
    yield* reportProblem(
      world,
      `${person.id} sent one form more than once and got different answers: ${answers.map(({ kind }) => kind).join(", ")}`,
    );
  }

  return first?.kind;
});

const askForTicketAgain = Effect.fnUntraced(function* (
  world: World,
  client: ConvexClient,
  person: Person,
  verification: Verification,
) {
  const sent = yield* attempt(world.ledger, "Ask for the ticket email again", () =>
    client.action(api.registrations.resendTicketWithCode, {
      eventSlug: world.events[person.event].slug,
      email: person.email,
      ...verification,
    }),
  );

  if (sent.kind === "sent") {
    world.ledger.resends.push({ event: person.event, email: person.email });
  }
});

/** Fills in the form for a free event once, from the first look at the page to a ticket, a waitlist place or giving up. */
const visitFreeEvent = Effect.fnUntraced(function* (
  world: World,
  person: Person,
): Effect.fn.Return<Outcome, Refused | Broken | StoryError, Scope.Scope> {
  const { client, page } = yield* openEventPage(world, person);

  yield* Effect.sleep(person.fillsFormForMs);

  const verification = yield* verifyEmail(world, person);

  if (!verification) return "gave up after being told to wait";

  const answer = yield* registerFree(world, client, page, person, verification);

  if (answer === "full") {
    world.ledger.refusals.push({ step: "Register", message: "full", cause: "event is full" });
    yield* joinWaitlist(world, client, person, verification);

    return "joined the waitlist";
  }

  if (answer === "already-registered") {
    world.ledger.refusals.push({
      step: "Register",
      message: "already-registered",
      cause: "already registered",
    });
    yield* askForTicketAgain(world, client, person, verification);

    return "registered";
  }

  if (answer === "registered") return "registered";

  yield* reportProblem(world, `${person.id} got an unexpected answer: ${answer ?? "none"}`);

  return "stopped by an error";
}, Effect.scoped);

const stripeSession = Schema.Struct({ amount_total: Schema.Finite, cancel_url: Schema.String });

const parseStripeSession = Schema.decodeUnknownSync(stripeSession);

const pressOnStripe = (world: World, sessionId: string, button: "pay" | "pay-delayed" | "expire") =>
  attempt(world.ledger, "Use the payment page", async () => {
    const reply = await fetch(`${world.services.stripeUrl}/checkout/${sessionId}/${button}`, {
      method: "POST",
      redirect: "manual",
    });

    if (reply.status >= 400) throw unexpectedReply("Use the payment page", reply.status);
  });

const readStripeSession = (world: World, sessionId: string) =>
  attempt(world.ledger, "Open the payment page", async () => {
    const reply = await fetch(`${world.services.stripeUrl}/v1/checkout/sessions/${sessionId}`, {
      headers: { authorization: `Bearer ${STRIPE_EMULATOR_SECRET_KEY}` },
    });

    const session: unknown = await reply.json();

    const { amount_total: cents, cancel_url: cancelUrl } = parseStripeSession(session);

    return { session, cents, cancelUrl };
  });

/** Sends Stripe's "payment finished" webhook the way Stripe does, `times` times at once with one event ID. */
const sendPaymentWebhook = Effect.fnUntraced(function* (
  world: World,
  sessionId: string,
  times: number,
) {
  const { session } = yield* readStripeSession(world, sessionId);
  const created = Math.floor((yield* Clock.currentTimeMillis) / 1000);

  const payload = JSON.stringify({
    id: `evt_${randomUUID().replaceAll("-", "")}`,
    object: "event",
    api_version: STRIPE_API_VERSION,
    created,
    data: { object: session },
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    type: "checkout.session.completed",
  });

  const signature = createHmac("sha256", STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET)
    .update(`${created}.${payload}`)
    .digest("hex");

  const send = attempt(world.ledger, "Deliver a payment webhook", async () => {
    const reply = await fetch(`${world.services.siteUrl}/webhooks/stripe`, {
      method: "POST",
      headers: { "Stripe-Signature": `t=${created},v1=${signature}` },
      body: payload,
    });

    /** 503 asks Stripe to deliver again later, which is a normal answer. */
    if (reply.status !== 200 && reply.status !== 503)
      throw unexpectedReply("Deliver a payment webhook", reply.status);

    return reply.status;
  });

  const statuses = yield* Effect.all(
    Array.from({ length: times }, () =>
      Effect.repeat(send, { until: (status) => status === 200, times: 5 }),
    ),
    { concurrency: "unbounded" },
  );

  if (statuses.some((status) => status !== 200)) {
    yield* reportProblem(world, `Huia never accepted the payment webhook for ${sessionId}`);
  }

  world.ledger.reached.add(
    times > 1 ? "a payment webhook arrived twice" : "a payment webhook arrived late",
  );
});

/** Waits on the "payment successful" page until it shows the ticket, checking with Stripe as that page does. */
const waitForPaidTicket = Effect.fnUntraced(function* (
  world: World,
  client: ConvexClient,
  person: Person,
  sessionId: string,
) {
  const latest = yield* subscribe(world, client, api.checkouts.lifecycle.statusBySession, {
    stripeSessionId: sessionId,
  });

  const first = yield* waitFor("The payment result page", latest);

  if (first.status === "pending") {
    yield* attempt(world.ledger, "Check the payment with Stripe", () =>
      client.action(api.checkouts.actions.reconcilePayment, { stripeSessionId: sessionId }),
    );
  }

  return yield* waitFor(`${person.id}'s ticket after paying`, () => {
    const status = latest();

    return status?.status === "completed" ? status.accessToken : undefined;
  });
});

/** Follows the payment page's Cancel link, which leads back to the event's own page. */
const cancelPayment = (world: World, cancelUrl: string) =>
  attempt(world.ledger, "Cancel at payment", async () => {
    const reply = await fetch(cancelUrl);

    if (!reply.ok || !cancelUrl.startsWith(world.services.appUrl))
      throw unexpectedReply("Cancel at payment", reply.status, cancelUrl);
  });

/** Lets a payment expire and waits for the app to give up the seat it was holding. */
const letPaymentExpire = Effect.fnUntraced(function* (
  world: World,
  client: ConvexClient,
  person: Person,
  sessionId: string,
) {
  const latest = yield* subscribe(world, client, api.checkouts.lifecycle.statusBySession, {
    stripeSessionId: sessionId,
  });

  yield* pressOnStripe(world, sessionId, "expire");
  yield* waitFor(`${person.id}'s expired payment giving its seat back`, () =>
    latest()?.status === "expired" ? true : undefined,
  );
});

/** Reads the ticket link from the confirmation email, for someone who closed the tab before seeing it. */
const ticketFromEmail = (world: World, person: Person) =>
  waitFor(`The confirmation email to ${person.id}`, () => {
    const subject = confirmationSubject(world.events[person.event].name);
    const email = world.inbox.find((mail) => mail.to === person.email && mail.subject === subject);

    return email && ticketTokenIn(email.html);
  });

const DISCOUNTS: Partial<Record<Person["payment"], string>> = {
  "half-price": DISCOUNT_CODES.half.code,
  "free-code": DISCOUNT_CODES.free.code,
  "wrong-code": WRONG_DISCOUNT_CODE,
};

/** Buys a dinner ticket, or changes their mind on the way. */
const visitPaidEvent = Effect.fnUntraced(function* (
  world: World,
  person: Person,
): Effect.fn.Return<Outcome, Refused | Broken | StoryError, Scope.Scope> {
  const submissionKey = randomUUID();
  const { client, page } = yield* openEventPage(world, person, submissionKey);

  yield* Effect.sleep(person.fillsFormForMs);

  const verification = yield* verifyEmail(world, person);

  if (!verification) return "gave up after being told to wait";

  const checkOut = (discountCode: string | undefined) =>
    attempt(world.ledger, "Start a payment", () =>
      client.action(api.checkouts.actions.createCheckout, {
        eventSlug: page.event.slug,
        attendeeName: person.name,
        attendeeEmail: person.email,
        answers: answerQuestions(page, person),
        discountCode,
        submissionKey,
        ...verification,
      }),
    );

  let answer = yield* checkOut(DISCOUNTS[person.payment]);

  if (answer.kind === "discount-code-rejected") {
    world.ledger.refusals.push({
      step: "Enter a wrong discount code",
      message: answer.message,
      cause: causeOf(answer.message),
    });
    answer = yield* checkOut(undefined);
  }

  if (answer.kind === "full") {
    world.ledger.refusals.push({ step: "Register", message: "full", cause: "event is full" });
    yield* joinWaitlist(world, client, person, verification);

    return "joined the waitlist";
  }

  const price = dinnerPriceFor(person.payment);

  if (answer.kind === "registered") {
    recordTicket(world, person, answer.accessToken, null);

    if (price > 0) yield* reportProblem(world, `${person.id} got a ${price} cent ticket for free`);
    else world.ledger.reached.add("a discount code made the dinner free");

    return "registered";
  }

  if (answer.kind !== "redirect") {
    yield* reportProblem(world, `${person.id} got an unexpected answer: ${answer.kind}`);

    return "stopped by an error";
  }

  const sessionId = new URL(answer.url).pathname.split("/").at(-1) ?? "";
  const { cents, cancelUrl } = yield* readStripeSession(world, sessionId);

  if (cents !== price) {
    yield* reportProblem(world, `${person.id} was asked for ${cents} cents instead of ${price}`);
  }

  yield* Effect.sleep(person.fillsFormForMs);

  if (person.payment === "cancels") {
    yield* cancelPayment(world, cancelUrl);
    world.ledger.reached.add("someone cancelled at payment");

    return "cancelled at payment";
  }

  if (person.payment === "expires") {
    yield* letPaymentExpire(world, client, person, sessionId);
    world.ledger.reached.add("a payment expired and gave its seat back");

    return "let the payment expire";
  }

  const heldBack = person.payment === "late-webhook" || person.payment === "duplicate-webhook";

  yield* pressOnStripe(world, sessionId, heldBack ? "pay-delayed" : "pay");
  world.ledger.payments.push({ event: person.event, email: person.email, sessionId, cents: price });

  if (heldBack) {
    const late = person.payment === "late-webhook";

    if (late) yield* Effect.sleep(LATE_WEBHOOK_MS);

    yield* sendPaymentWebhook(world, sessionId, late ? 1 : 2);
  }

  const accessToken = heldBack
    ? yield* ticketFromEmail(world, person)
    : yield* waitForPaidTicket(world, client, person, sessionId);

  recordTicket(world, person, accessToken, price);

  if (person.payment === "half-price") world.ledger.reached.add("a discount code halved the price");

  return "registered";
}, Effect.scoped);

function visitOnce(world: World, person: Person) {
  return person.event === "dinner" ? visitPaidEvent(world, person) : visitFreeEvent(world, person);
}

/** Address of someone's phone, which is on another network than the computer they first registered with. */
const phoneAddress = (world: World, person: Person) =>
  `127.78.0.${2 + (world.people.findIndex(({ id }) => id === person.id) % 250)}`;

/** Runs one person's whole visit and records how it ended. A failure stops them, not the crowd. */
export const visit = Effect.fn("visit")(function* (world: World, person: Person) {
  yield* Effect.sleep(person.arrivesAfterMs);

  const story = Effect.gen(function* () {
    if (person.habit === "abandons") {
      yield* Effect.scoped(openEventPage(world, person));

      return "abandoned the form" as const;
    }

    /** Reloading before asking for a code loses the form, so they start again. */
    if (person.habit === "reloads") yield* Effect.scoped(openEventPage(world, person));

    const outcome = yield* visitOnce(world, person);

    /** They forget they have registered and try again on their phone. */
    if (person.habit === "registers-twice" && outcome === "registered") {
      yield* visitOnce(world, { ...person, address: phoneAddress(world, person) });
    }

    return outcome;
  });

  const stopVisit = ({ message }: Refused | Broken | StoryError) =>
    Effect.as(reportProblem(world, `${person.id}: ${message}`), "stopped by an error" as const);

  const outcome = yield* story.pipe(
    Effect.catchTags({ Refused: stopVisit, Broken: stopVisit, StoryError: stopVisit }),
  );

  world.ledger.outcomes.set(person.id, { event: person.event, outcome });
  yield* note(
    world.ledger,
    `${person.id} (${person.event === "dinner" ? person.payment : person.habit}): ${outcome}`,
  );
});

/**
 * Runs the visit of someone from the waitlist who opens the "a spot has opened" email on their phone.
 *
 * From the same network they would first wait out the one-minute gap between codes, which this compressed day would turn into its longest step.
 */
export const comeBack = Effect.fn("comeBack")(function* (world: World, person: Person) {
  yield* visit(world, {
    ...person,
    habit: "none",
    payment: "pays",
    address: phoneAddress(world, person),
    arrivesAfterMs: person.comesBackAfterMs,
  });

  if (heldTickets(world.ledger, person.event).some(({ email }) => email === person.email)) {
    world.ledger.reached.add("someone took a freed spot at the fair");
  }
});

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
import { DISCOUNT_CODES, priceFor } from "./cast.ts";
import type { Person } from "./cast.ts";
import {
  attempt,
  losableNetwork,
  openTab,
  requestCode,
  subscribe,
  unexpectedReply,
  whileCutOff,
} from "./client.ts";
import type { Broken, LosableNetwork, Refused } from "./client.ts";
import { causeOf, heldTickets, note, timed, workAround } from "./ledger.ts";
import type { Outcome } from "./ledger.ts";
import { randomFor } from "./random.ts";
import { StoryError, reportProblem, waitFor } from "./world.ts";
import type { Lingering, Verification, World } from "./world.ts";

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
  const network = losableNetwork();
  const client = yield* openTab(world, { webSocketConstructor: network.LosableWebSocket });
  const { slug } = world.events[person.event];

  const latest = yield* subscribe(world, client, api.events.queries.getPublic, {
    eventSlug: slug,
    submissionKey,
  });

  const page = yield* waitFor(`Loading /events/${slug}`, () => latest() ?? undefined).pipe(
    timed(world.ledger, "Load the event page"),
  );

  return { client, page, readPage: latest, network };
});

type EventTab = Effect.Success<ReturnType<typeof openEventPage>>;

type Answer = {
  readonly fieldId: string;
  readonly label: string;
  readonly given: ParticipantAnswerInput;
  /** The same answer as an organiser would read it. */
  readonly read: string;
};

function answersOf(page: PublicEvent, person: Person): Answer[] {
  return page.fields.map((field, index) => {
    const { _id: fieldId, label, type, options } = field;
    const option = options[person.id.length % Math.max(1, options.length)];

    if (type === "checkbox") return { fieldId, label, given: true, read: "TRUE" };

    if (type === "select" && option) {
      const given = { optionId: option.id, label: option.label };

      return { fieldId, label, given, read: option.label };
    }

    if (type === "phone") {
      return {
        fieldId,
        label,
        given: { country: "NZ", text: "021 123 4567" },
        read: "+64211234567",
      };
    }

    if (person.writes !== undefined) {
      /** Only a long answer has room for a new line. */
      const text = type === "textarea" ? person.writes : person.writes.replaceAll("\n", " ").trim();

      return { fieldId, label, given: text, read: text };
    }

    const text = `Answer ${index + 1}: no nuts, "please" (${person.name})`;

    return { fieldId, label, given: text, read: text };
  });
}

const answerQuestions = (page: PublicEvent, person: Person) =>
  Object.fromEntries(answersOf(page, person).map(({ fieldId, given }) => [fieldId, given]));

/** Reads how long a refusal asks someone to wait. A message that names no time is read as a minute. */
export function waitAskedFor(message: string): number {
  const seconds = /Wait (\d+) seconds?/.exec(message)?.[1];

  if (seconds !== undefined) return Number(seconds) * 1000;

  if (message.includes("in a moment")) return 5_000;

  return message.includes("in a few minutes") ? 180_000 : 60_000;
}

/** Reads the answer to every request for a code, and gets the code from the email. */
const readCode = Effect.fnUntraced(function* (world: World, person: Person, since: number) {
  const { name } = world.events[person.event];

  const email = yield* waitFor(`The verification email to ${person.id}`, () =>
    world.inbox
      .slice(since)
      .findLast(
        ({ to, subject }) =>
          to === person.email && subject.endsWith(`is your verification code for ${name}`),
      ),
  ).pipe(timed(world.ledger, "Receive the emailed code"));

  return email.subject.slice(0, 6);
});

/**
 * Gets a verification code by email. When told to wait, they wait that long and a little more, then try again, as often as they have patience for.
 *
 * @returns The code, or `undefined` once they give up.
 */
const verifyEmail = Effect.fn("verifyEmail")(function* (world: World, person: Person) {
  const { slug } = world.events[person.event];

  for (let waits = 0; ; waits += 1) {
    const alreadyRead = world.inbox.length;

    const answer = yield* requestCode(world, {
      eventSlug: slug,
      email: person.typesEmailAs,
      address: person.address,
    }).pipe(
      Effect.map((verificationRequest) => ({ verificationRequest })),
      Effect.catchTags({
        Refused: ({ message }) => Effect.succeed({ message }),
        /** The form says to wait and try again, so they do, but a server error is still a problem. */
        Broken: ({ message }) =>
          Effect.as(reportProblem(world, `${person.id}: ${message}`), { message }),
      }),
    );

    if ("verificationRequest" in answer) {
      return {
        verificationRequest: answer.verificationRequest,
        verificationCode: yield* readCode(world, person, alreadyRead),
      };
    }

    const gaveUp = waits === person.patience;

    const { event, id: who } = person;

    if (waits === 0) {
      world.ledger.toldToWait.push({ event, email: person.email, message: answer.message });
    } else {
      world.ledger.waitsInVain.push({ event, who, message: answer.message, waits, gaveUp });
    }

    if (gaveUp) return undefined;

    yield* Effect.sleep(waitAskedFor(answer.message) + person.dawdlesMs);
  }
});

/**
 * Joins the waitlist with a verified code and records when the person asked, so that a later freed seat knows whether they joined again after being emailed.
 *
 * @returns Nothing, or fails with `Refused` when the app turned the request away and `Broken` when it did not answer properly. A reply other than "joined" is reported as a problem.
 */
export const joinWaitlist = Effect.fn("joinWaitlist")(function* (
  world: World,
  client: ConvexClient,
  person: Person,
  verification: Verification,
) {
  const at = yield* Clock.currentTimeMillis;

  const joined = yield* attempt(world.ledger, "Join the waitlist", () =>
    client.action(api.waitlist.join, {
      eventSlug: world.events[person.event].slug,
      name: person.name,
      email: person.typesEmailAs,
      ...verification,
    }),
  );

  if (joined.kind !== "joined") {
    return yield* reportProblem(world, `${person.id} could not join the waitlist: ${joined.kind}`);
  }

  world.ledger.waitlisted.push({ event: person.event, email: person.email, at });
});

/** Records that someone was told they have a ticket. Being told twice about one ticket is not two tickets. */
export function recordTicket(
  world: World,
  page: PublicEvent,
  person: Person,
  accessToken: string,
  paidCents: number | null,
) {
  const known = world.ledger.tickets.some((ticket) => ticket.accessToken === accessToken);

  if (!known) {
    world.ledger.tickets.push({
      event: person.event,
      email: person.email,
      name: person.name,
      answers: Object.fromEntries(answersOf(page, person).map(({ label, read }) => [label, read])),
      accessToken,
      paidCents,
    });
  }
}

const mistype = (code: string) => (code === "000000" ? "111111" : "000000");

const submitFreeForm = (
  world: World,
  client: ConvexClient,
  page: PublicEvent,
  person: Person,
  verification: Verification,
) =>
  attempt(world.ledger, "Register", () =>
    client.action(api.registrations.register, {
      eventSlug: page.event.slug,
      attendeeName: person.name,
      attendeeEmail: person.typesEmailAs,
      answers: answerQuestions(page, person),
      ...verification,
    }),
  );

const gaveUp = ({ id }: Person) =>
  new StoryError({
    operation: "Ask for a verification code",
    reason: "GaveUp",
    message: `${id} gave up after being told to wait.`,
  });

/**
 * Opens the form for a free event and gets a code, for a scene that decides when to send it and as the page looked when.
 *
 * @returns The form, or fails with `StoryError` when they give up after being told to wait.
 */
export const fillInFreeForm = Effect.fn("fillInFreeForm")(function* (world: World, person: Person) {
  const { client, page, readPage, network } = yield* openEventPage(world, person);
  const verification = yield* verifyEmail(world, person);

  if (!verification) return yield* gaveUp(person);

  return {
    client,
    network,
    verification,
    page,
    readPage,
    submit: (shown: PublicEvent) => submitFreeForm(world, client, shown, person, verification),
  };
});

/** The connection drops while the form is on its way and comes back a few seconds later. The page can't know whether it arrived. */
export const loseConnection = Effect.fn("loseConnection")(function* (
  network: LosableNetwork,
  submit: Effect.Effect<unknown, Refused | Broken>,
) {
  const unanswered = Effect.catchTag(submit, "Broken", (failure: Broken) =>
    failure.message.includes("Connection lost") ? Effect.void : Effect.fail(failure),
  );

  yield* whileCutOff(network, unanswered);
});

const registerFree = Effect.fnUntraced(function* (
  world: World,
  { client, network }: Pick<EventTab, "client" | "network">,
  page: PublicEvent,
  person: Person,
  verification: Verification,
) {
  const submit = (verificationCode: string) =>
    submitFreeForm(world, client, page, person, { ...verification, verificationCode });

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

  if (person.habit === "loses-connection") {
    yield* loseConnection(network, submit(verification.verificationCode));
    world.ledger.reached.add("someone lost their connection while sending the form");
  }

  const clicks = person.habit === "double-clicks" ? 2 : 1;

  const answers = yield* Effect.all(
    Array.from({ length: clicks }, () => submit(verification.verificationCode)),
    { concurrency: "unbounded" },
  );

  /** The page reloaded before the answer arrived, so the browser sends the same form again. */
  if (person.habit === "retries") answers.push(yield* submit(verification.verificationCode));

  for (const answer of answers) {
    if (answer.kind === "registered") recordTicket(world, page, person, answer.accessToken, null);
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

export const askForTicketAgain = Effect.fn("askForTicketAgain")(function* (
  world: World,
  client: ConvexClient,
  person: Person,
  verification: Verification,
  /** Connection to lose while the first try is on its way. */
  network?: LosableNetwork,
) {
  const ask = attempt(world.ledger, "Ask for the ticket email again", () =>
    client.action(api.registrations.resendTicketWithCode, {
      eventSlug: world.events[person.event].slug,
      email: person.typesEmailAs,
      ...verification,
    }),
  );

  if (network) yield* loseConnection(network, ask);

  const sent = yield* ask;

  if (sent.kind === "sent") {
    world.ledger.resends.push({ event: person.event, email: person.email });
  } else {
    yield* reportProblem(
      world,
      `${person.id} asked for their ticket again and was not sent it: ${sent.kind}`,
    );
  }
});

/** Fills in the form for a free event once, from the first look at the page to a ticket, a waitlist place or giving up. */
const visitFreeEvent = Effect.fnUntraced(function* (
  world: World,
  person: Person,
): Effect.fn.Return<Outcome, Refused | Broken | StoryError, Scope.Scope> {
  const { client, page, network } = yield* openEventPage(world, person);

  yield* Effect.sleep(person.fillsFormForMs);

  const verification = yield* verifyEmail(world, person);

  if (!verification) return "gave up after being told to wait";

  const answer = yield* registerFree(world, { client, network }, page, person, verification);

  if (answer === "full") {
    yield* waitInstead(world, person, { client, verification });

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

const stripeSession = Schema.Struct({
  amount_total: Schema.Finite,
  payment_status: Schema.String,
});

const parseStripeSession = Schema.decodeUnknownSync(stripeSession);

export const pressOnStripe = (
  world: World,
  sessionId: string,
  button: "pay" | "pay-delayed" | "expire",
) =>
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

    const { amount_total: cents, payment_status } = parseStripeSession(session);

    return { session, cents, isPaid: payment_status === "paid" };
  });

/** Whether Stripe took the money for a payment. */
export const isPaid = (world: World, sessionId: string) =>
  Effect.map(readStripeSession(world, sessionId), (session) => session.isPaid);

/** Sends Stripe's "payment finished" webhook the way Stripe does, `times` times at once with one event ID. */
export const sendPaymentWebhook = Effect.fn("sendPaymentWebhook")(function* (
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

/** Lets a payment expire, as Stripe does once someone has left its page open for long enough. */
export const letPaymentExpire = Effect.fn("letPaymentExpire")(function* (
  world: World,
  { person, sessionId }: Lingering,
) {
  const client = yield* openTab(world);

  const latest = yield* subscribe(world, client, api.checkouts.lifecycle.statusBySession, {
    stripeSessionId: sessionId,
  });

  yield* pressOnStripe(world, sessionId, "expire");
  yield* waitFor(`${person.id}'s payment expiring`, () =>
    latest()?.status === "expired" ? true : undefined,
  );
  world.ledger.reached.add("a payment expired and gave its seat back");
  world.ledger.outcomes.set(person.id, { event: person.event, outcome: "let the payment expire" });
}, Effect.scoped);

/** Reads the ticket link from the confirmation email, for someone who closed the tab before seeing it. */
export const ticketFromEmail = (world: World, person: Person) =>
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

/**
 * Opens the form for a paid event and gets a code, ready to press "Continue to payment". Two forms with one `submissionKey` are the same browser tab.
 *
 * @returns The form, or fails with `StoryError` when they give up after being told to wait.
 */
export const fillInPaidForm = Effect.fn("fillInPaidForm")(function* (
  world: World,
  person: Person,
  submissionKey: string = randomUUID(),
) {
  const { client, page, network } = yield* openEventPage(world, person, submissionKey);

  yield* Effect.sleep(person.fillsFormForMs);

  const verification = yield* verifyEmail(world, person);

  if (!verification) return yield* gaveUp(person);

  return {
    client,
    network,
    page,
    submissionKey,
    verification,
    checkOut: (discountCode?: string) =>
      attempt(world.ledger, "Start a payment", () =>
        client.action(api.checkouts.actions.createCheckout, {
          eventSlug: page.event.slug,
          attendeeName: person.name,
          attendeeEmail: person.typesEmailAs,
          answers: answerQuestions(page, person),
          discountCode,
          submissionKey,
          ...verification,
        }),
      ),
  };
});

/** A form that `fillInPaidForm` filled in. */
export type PaidForm = Effect.Success<ReturnType<typeof fillInPaidForm>>;

/** Answer to pressing "Continue to payment". */
export type CheckoutAnswer = Effect.Success<ReturnType<PaidForm["checkOut"]>>;

/** Reads which Stripe payment page an answer leads to. */
export const paymentIn = (url: string) => new URL(url).pathname.split("/").at(-1) ?? "";

/**
 * Presses Pay on a payment page that a newer one has replaced.
 *
 * @returns Whether Stripe took the money.
 */
export const payOnOldPage = Effect.fn("payOnOldPage")(function* (world: World, sessionId: string) {
  yield* pressOnStripe(world, sessionId, "pay");

  return yield* isPaid(world, sessionId);
});

/** Compares the amount on the payment page with what the organiser's prices say. */
export const checkAmount = Effect.fn("checkAmount")(function* (
  world: World,
  person: Person,
  sessionId: string,
  price: number,
) {
  const { cents } = yield* readStripeSession(world, sessionId);

  if (cents !== price) {
    yield* reportProblem(world, `${person.id} was asked for ${cents} cents instead of ${price}`);
  }
});

/** Pays on the payment page and waits for the ticket. */
export const payForTicket = Effect.fn("payForTicket")(function* (
  world: World,
  person: Person,
  { client, page }: PaidForm,
  sessionId: string,
  price: number,
) {
  yield* pressOnStripe(world, sessionId, "pay");
  world.ledger.payments.push({ event: person.event, email: person.email, sessionId, cents: price });
  recordTicket(
    world,
    page,
    person,
    yield* waitForPaidTicket(world, client, person, sessionId),
    price,
  );
});

/** Buys a ticket to a paid event, or changes their mind on the way. */
const visitPaidEvent = Effect.fnUntraced(function* (
  world: World,
  person: Person,
): Effect.fn.Return<Outcome, Refused | Broken | StoryError, Scope.Scope> {
  const form = yield* fillInPaidForm(world, person).pipe(
    Effect.catchTag("StoryError", (failure) =>
      failure.reason === "GaveUp" ? Effect.undefined : Effect.fail(failure),
    ),
  );

  if (!form) return "gave up after being told to wait";

  const { page, submissionKey, checkOut } = form;

  if (person.habit === "loses-connection") {
    yield* loseConnection(form.network, checkOut(DISCOUNTS[person.payment]));
    world.ledger.reached.add("someone lost their connection on the way to the payment page");
  }

  let answer = yield* checkOut(DISCOUNTS[person.payment]);

  if (answer.kind === "discount-code-rejected") {
    world.ledger.refusals.push({
      step: "Enter a wrong discount code",
      message: answer.message,
      cause: causeOf(answer.message),
    });
    world.ledger.reached.add("a made-up discount code was refused");
    answer = yield* checkOut(undefined);
  } else if (person.payment === "wrong-code" && answer.kind !== "full") {
    yield* reportProblem(world, `${person.id} used a made-up discount code and was not told so`);
  }

  if (answer.kind === "full") {
    yield* waitInstead(world, person, form);

    return "joined the waitlist";
  }

  const price = priceFor(world.events[person.event], person.payment);

  if (answer.kind === "registered") {
    recordTicket(world, page, person, answer.accessToken, null);

    if (price > 0) yield* reportProblem(world, `${person.id} got a ${price} cent ticket for free`);
    else world.ledger.reached.add("a discount code made the dinner free");

    return "registered";
  }

  if (answer.kind !== "redirect") {
    yield* reportProblem(world, `${person.id} got an unexpected answer: ${answer.kind}`);

    return "stopped by an error";
  }

  const sessionId = paymentIn(answer.url);

  yield* checkAmount(world, person, sessionId, price);
  yield* Effect.sleep(person.fillsFormForMs);

  /** They leave the page open until after the rush, when the dinner is full and others are waiting for their seat. */
  if (person.payment === "cancels" || person.payment === "expires") {
    world.lingering.push({ person, sessionId, submissionKey });

    return "left the payment page open";
  }

  if (person.payment !== "late-webhook" && person.payment !== "duplicate-webhook") {
    yield* payForTicket(world, person, form, sessionId, price);

    if (person.payment === "half-price")
      world.ledger.reached.add("a discount code halved the price");

    return "registered";
  }

  const isLate = person.payment === "late-webhook";

  yield* pressOnStripe(world, sessionId, "pay-delayed");
  world.ledger.payments.push({ event: person.event, email: person.email, sessionId, cents: price });

  if (isLate) yield* Effect.sleep(LATE_WEBHOOK_MS);

  yield* sendPaymentWebhook(world, sessionId, isLate ? 1 : 2);
  world.ledger.reached.add(
    isLate ? "a payment webhook arrived late" : "a payment webhook arrived twice",
  );
  recordTicket(world, page, person, yield* ticketFromEmail(world, person), price);

  return "registered";
}, Effect.scoped);

/** Joins the waitlist with the same code, as the page offers someone who has just been told the event is full. */
export const waitInstead = Effect.fn("waitInstead")(function* (
  world: World,
  person: Person,
  { client, verification }: Pick<PaidForm, "client" | "verification">,
) {
  world.ledger.refusals.push({ step: "Register", message: "full", cause: "event is full" });
  yield* joinWaitlist(world, client, person, verification);
});

function visitOnce(world: World, person: Person) {
  return world.events[person.event].priceCents > 0
    ? visitPaidEvent(world, person)
    : visitFreeEvent(world, person);
}

/** Someone goes on with their phone, which is on another network than the computer they first registered with. */
export const onPhone = (world: World, person: Person): Person => {
  workAround(
    world.ledger,
    "Someone came back on another network. On the same one they would have had to wait a minute for another code",
  );

  return { ...person, address: `127.78.0.${2 + randomFor(world.seed, person.id).int(0, 249)}` };
};

/** Runs one person's whole visit and records how it ended. A failure stops them, not the crowd. */
export const visit = Effect.fn("visit")(function* (world: World, person: Person) {
  yield* Effect.sleep(person.arrivesAfterMs);

  const story = Effect.gen(function* () {
    const outcome = yield* visitOnce(world, person).pipe(
      /** Someone just gave a seat back, and the page tells them to register after all. */
      Effect.catchTag("Refused", (refusal) =>
        causeOf(refusal.message) === "a spot opened meanwhile"
          ? visitOnce(world, { ...person, habit: "none" })
          : Effect.fail(refusal),
      ),
    );

    /** They forget they have registered and try again on their phone. */
    if (person.habit === "registers-twice" && outcome === "registered") {
      yield* visitOnce(world, {
        ...onPhone(world, person),
        typesEmailAs: person.email.toUpperCase(),
      });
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

/** Runs the visit of someone from the waitlist who opens the "a spot has opened" email on their phone. */
export const comeBack = Effect.fn("comeBack")(function* (world: World, person: Person) {
  yield* visit(world, {
    ...onPhone(world, person),
    habit: "none",
    payment: "pays",
    arrivesAfterMs: person.comesBackAfterMs,
  });

  if (
    person.event !== "tasting" &&
    heldTickets(world.ledger, person.event).some(({ email }) => email === person.email)
  ) {
    world.ledger.reached.add(
      person.event === "dinner"
        ? "someone took a freed spot at the dinner"
        : "someone took a freed spot at the fair",
    );
  }
});

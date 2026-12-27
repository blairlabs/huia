import { Effect } from "effect";
import { api } from "../../convex/_generated/api.js";
import { planGuest } from "./cast.ts";
import type { Person } from "./cast.ts";
import { attempt, openTab, requestCode, unexpectedReply } from "./client.ts";
import type { RuleInfo } from "./rules.ts";
import {
  askForTicketAgain,
  confirmationSubject,
  fillInFreeForm,
  joinWaitlist,
  loseConnection,
  onPhone,
  recordTicket,
  ticketFromEmail,
  visit,
} from "./visitor.ts";
import { StoryError, reportProblem } from "./world.ts";
import type { World } from "./world.ts";

/** Fills in the form for the conference and sends it, which must give them a ticket. */
const registerForConference = Effect.fnUntraced(function* (world: World, person: Person) {
  const form = yield* fillInFreeForm(world, person);
  const answer = yield* form.submit(form.page);

  if (answer.kind !== "registered") {
    return yield* new StoryError({
      operation: "Register for the conference",
      reason: "Unexpected",
      message: `${person.id} should have got a ticket and got: ${answer.kind}`,
    });
  }

  recordTicket(world, form.page, person, answer.accessToken, null);
  world.ledger.outcomes.set(person.id, { event: person.event, outcome: "registered" });

  return answer.accessToken;
}, Effect.scoped);

/** Someone registers for the fair and goes straight on to the conference, from the same phone and with the same email address. */
export const registerForTwoEvents = Effect.fn("registerForTwoEvents")(function* (world: World) {
  const atFair = planGuest(world.seed, "fair", "Ana");

  yield* visit(world, atFair);
  yield* visit(world, { ...atFair, id: "conference-ana", event: "conference" });

  const { outcome } = world.ledger.outcomes.get("conference-ana") ?? {};

  if (outcome !== "registered") {
    yield* reportProblem(
      world,
      `${atFair.email} registered for a second event and ended as: ${outcome ?? "nothing"}`,
    );
  }

  world.ledger.reached.add("one person signed up for two events in a row");
});

/** Someone is told the fair is full and joins the waitlist, but their connection drops before the answer comes. They press the button again. */
export const loseWaitlistAnswer = Effect.fn("loseWaitlistAnswer")(function* (world: World) {
  const person = planGuest(world.seed, "fair", "Kahu");
  const form = yield* fillInFreeForm(world, person);
  const answer = yield* form.submit(form.page);

  if (answer.kind !== "full") {
    return yield* reportProblem(world, `${person.id} came to a full fair and got: ${answer.kind}`);
  }

  world.ledger.refusals.push({ step: "Register", message: "full", cause: "event is full" });

  const join = joinWaitlist(world, form.client, person, form.verification);

  yield* loseConnection(form.network, join);
  yield* join;
  world.ledger.outcomes.set(person.id, { event: "fair", outcome: "joined the waitlist" });
  world.ledger.reached.add("someone lost their connection while joining the waitlist");
}, Effect.scoped);

/** Someone asks for their ticket email again, and their connection drops before the answer comes. They ask once more, which must not send it twice. */
export const loseResendAnswer = Effect.fn("loseResendAnswer")(function* (world: World) {
  const person = planGuest(world.seed, "conference", "Tia");

  yield* registerForConference(world, person);

  const again = onPhone(world, person);
  const form = yield* fillInFreeForm(world, again);
  const answer = yield* form.submit(form.page);

  if (answer.kind !== "already-registered") {
    return yield* reportProblem(world, `${person.id} registered twice and got: ${answer.kind}`);
  }

  yield* askForTicketAgain(world, form.client, again, form.verification, form.network);
  world.ledger.reached.add("someone lost their connection while asking for their ticket again");
}, Effect.scoped);

const TOLD_OF_BOUNCE: RuleInfo = {
  name: "Someone whose address takes no more mail is told so",
  severity: "major",
  experience:
    "One email to someone bounced or was marked as spam months ago. Every form now tells them to check their email for a code that is never sent, and nothing says to use another address.",
};

/** How long someone looks at their empty inbox. Codes arrive within a second or two. */
const LOOKS_FOR_CODE_MS = 8_000;

/** Someone's ticket email comes back as undeliverable, and they then ask for a code for another event with the same address. Nobody presses the bounce: the dev mailbox plays the part of Resend's webhook. */
export const registerAfterBounce = Effect.fn("registerAfterBounce")(function* (world: World) {
  const person = planGuest(world.seed, "conference", "Rewi");

  yield* registerForConference(world, person);
  yield* ticketFromEmail(world, person);

  const client = yield* openTab(world);

  yield* attempt(world.ledger, "Bounce an email", async () => {
    const sent = await client.query(api.dev.outbox.list, {});

    const ticketEmail = sent?.find(
      ({ to, subject }) =>
        to === person.email && subject === confirmationSubject(world.events.conference.name),
    );

    if (!ticketEmail) throw unexpectedReply("Bounce an email", 0, `no ticket for ${person.email}`);

    await client.mutation(api.dev.outbox.simulateProblem, {
      outboxId: ticketEmail._id,
      type: "email.bounced",
    });
  });
  world.ledger.bounced.add(person.email);

  const alreadyRead = world.inbox.length;

  const told = yield* requestCode(world, {
    eventSlug: world.events.fair.slug,
    email: person.email,
    address: onPhone(world, person).address,
  }).pipe(
    Effect.as(null),
    Effect.catchTag("Refused", ({ message }) => Effect.succeed(message)),
  );

  yield* Effect.sleep(LOOKS_FOR_CODE_MS);

  const isSent = world.inbox.slice(alreadyRead).some(({ to }) => to === person.email);

  if (told === null && !isSent) {
    world.violations.push({
      rule: TOLD_OF_BOUNCE,
      found: `${person.email} bounced once. The form for another event said a code was on its way, and none was sent`,
    });
  }

  world.ledger.reached.add("someone whose ticket email bounced registered for another event");
}, Effect.scoped);

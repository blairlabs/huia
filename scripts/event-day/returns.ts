import { Clock, Effect } from "effect";
import { api } from "../../convex/_generated/api.js";
import { planGuest } from "./cast.ts";
import type { Person } from "./cast.ts";
import { attempt } from "./client.ts";
import { eventIdOf, openHelper } from "./doors.ts";
import { causeOf, note, workAround } from "./ledger.ts";
import {
  askForTicketAgain,
  fillInFreeForm,
  joinWaitlist,
  loseConnection,
  phoneAddress,
  recordTicket,
  verifyEmail,
  visit,
} from "./visitor.ts";
import { StoryError, reportProblem } from "./world.ts";
import type { Verification, World } from "./world.ts";

/** Fills in the form for the conference and sends it, which must give them a ticket. */
const registerForConference = Effect.fnUntraced(function* (world: World, person: Person) {
  const form = yield* fillInFreeForm(world, person);

  if (!form) {
    return yield* new StoryError({
      operation: "Fill in the form for the conference",
      reason: "Unexpected",
      message: `${person.id} never got a verification code.`,
    });
  }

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

/** The organiser deletes someone by mistake, who then registers again. */
export const deleteAndReturn = Effect.fn("deleteAndReturn")(function* (world: World) {
  const person = planGuest(world.seed, "conference", "Moana");
  const firstToken = yield* registerForConference(world, person);
  const { client: organizer } = yield* openHelper(world, "the organiser", world.dashboard);

  yield* attempt(world.ledger, "Delete a registration", async () => {
    const [found] = await organizer.query(api.registrations.searchForCheckIn, {
      eventId: eventIdOf(world, "conference"),
      term: person.email,
    });

    if (found) await organizer.mutation(api.registrations.remove, { registrationId: found._id });
  });

  const deleted = world.ledger.tickets.find(({ accessToken }) => accessToken === firstToken);

  if (deleted) world.ledger.removed.push(deleted);

  workAround(
    world.ledger,
    "Someone came back on another network. On the same one they would have had to wait a minute for another code",
  );
  yield* registerForConference(world, { ...person, address: phoneAddress(world, person) });
  world.ledger.reached.add("someone whose registration was deleted registered again");
}, Effect.scoped);

/** Longest a verification code works, with a few seconds to be sure. */
const CODE_LIFETIME_MS = 10 * 60_000 + 5_000;

/** Someone asks for a code and is called away before they enter it. */
export const saveCode = Effect.fn("saveCode")(function* (world: World) {
  const person = planGuest(world.seed, "conference", "Lana");
  const askedAt = yield* Clock.currentTimeMillis;
  const verification: Verification | undefined = yield* verifyEmail(world, person);

  if (verification) world.savedCodes.push({ person, verification, askedAt });
  else yield* reportProblem(world, `${person.id} never got a verification code to save`);
});

/** Whoever was called away comes back to the open form, enters their old code and then asks for a new one. */
export const useSavedCodes = Effect.fn("useSavedCodes")(function* (world: World) {
  for (const { person, verification, askedAt } of world.savedCodes) {
    const age = (yield* Clock.currentTimeMillis) - askedAt;

    yield* Effect.sleep(Math.max(0, CODE_LIFETIME_MS - age));

    const form = yield* fillInFreeForm(world, person, verification);
    const answer = yield* form?.submit(form.page) ?? Effect.undefined;

    if (answer?.kind === "code-rejected") {
      const { message } = answer;

      world.ledger.refusals.push({
        step: "Enter an expired verification code",
        message,
        cause: causeOf(message),
      });
    } else {
      yield* reportProblem(
        world,
        `${person.id} used a code after it expired and got: ${answer?.kind ?? "no form"}`,
      );
    }

    yield* registerForConference(world, person);
    yield* note(world.ledger, `${person.id} registered with a new code after the first expired`);
  }
}, Effect.scoped);

/** Someone is told the fair is full and joins the waitlist, but their connection drops before the answer comes. They press the button again. */
export const loseWaitlistAnswer = Effect.fn("loseWaitlistAnswer")(function* (world: World) {
  const person = planGuest(world.seed, "fair", "Kahu");
  const form = yield* fillInFreeForm(world, person);

  if (!form) return yield* reportProblem(world, `${person.id} never got a verification code`);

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

  const onPhone = { ...person, address: phoneAddress(world, person) };
  const form = yield* fillInFreeForm(world, onPhone);

  if (!form) return yield* reportProblem(world, `${person.id} never got a verification code`);

  const answer = yield* form.submit(form.page);

  if (answer.kind !== "already-registered") {
    return yield* reportProblem(world, `${person.id} registered twice and got: ${answer.kind}`);
  }

  yield* askForTicketAgain(world, form.client, onPhone, form.verification, form.network);
  world.ledger.reached.add("someone lost their connection while asking for their ticket again");
}, Effect.scoped);

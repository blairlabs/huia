import { Effect } from "effect";
import { inBrowser, inTab, openBrowserPage } from "./browser.ts";
import { recordBrowserScan } from "./doors.ts";
import { answerText } from "./finalState.ts";
import { heldTickets, note } from "./ledger.ts";
import {
  checkInByHand,
  grantHelperRole,
  openEditParticipant,
  openEventPage,
  saveField,
  signInAsHelper,
  signOut,
} from "./organizer.ts";
import type { RuleInfo } from "./rules.ts";
import type { StaffAccount } from "./services.ts";
import { readTable, reportProblem } from "./world.ts";
import type { World } from "./world.ts";

const OVERWRITTEN: RuleInfo = {
  name: "Two organisers who edit the same person both keep their change, or one is told",
  severity: "major",
  experience:
    "An allergy that one organiser wrote down disappears because a colleague, whose page was older, corrected a name.",
};

const QUESTION = "Dietary requirements";

const ALLERGY = "Allergic to nuts, called today";

/** One organiser opens a participant to correct their name. Before they save, a colleague saves a new answer for the same person. */
export const editFromOlderPage = Effect.fn("editFromOlderPage")(function* (world: World) {
  const { tickets } = world.ledger;

  const ticket = heldTickets(world.ledger, "fair").find(
    ({ email }) => !email.includes(".browser@"),
  );

  if (!ticket) return;

  const name = `${ticket.name} Jr`;

  const isRefused = yield* inTab(world, (older) =>
    Effect.gen(function* () {
      const dialog = yield* openEditParticipant(world, older, "fair", ticket.email);

      yield* inTab(world, (newer) =>
        Effect.gen(function* () {
          const theirs = yield* openEditParticipant(world, newer, "fair", ticket.email);

          yield* inBrowser(world, "Save a participant", async () => {
            await theirs.getByRole("textbox", { name: QUESTION }).fill(ALLERGY);
            await theirs.getByRole("button", { name: "Save changes" }).click();
            await theirs.waitFor({ state: "hidden" });
          });
        }),
      );

      return yield* inBrowser(world, "Save a participant from an older page", async () => {
        await dialog.getByRole("textbox", { name: "Name" }).fill(name);
        await dialog.getByRole("button", { name: "Save changes" }).click();

        return await dialog.waitFor({ state: "hidden", timeout: 5_000 }).then(
          () => false,
          () => true,
        );
      });
    }),
  );

  const eventId = world.eventIds.get("fair");

  const stored = (yield* readTable(world.services, "registrations")).find(
    (row) => row.eventId === eventId && row.attendeeEmail === ticket.email,
  );

  const answer = Object.values(stored?.fieldValues ?? {}).find(
    ({ labelSnapshot }) => labelSnapshot === QUESTION,
  )?.value;

  const answered = answerText(answer ?? null);

  if (answered !== ALLERGY || (!isRefused && stored?.attendeeName !== name)) {
    world.violations.push({
      rule: OVERWRITTEN,
      found: `One organiser saved "${ALLERGY}" for ${ticket.email}, and another, whose page was older, then corrected the name. Nobody was told, and what is stored is "${answered}" and "${stored?.attendeeName ?? "nobody"}"`,
    });
  }

  /** The rest of the day goes by what is stored, so that this is reported only once. */
  tickets[tickets.indexOf(ticket)] = {
    ...ticket,
    name: stored?.attendeeName ?? ticket.name,
    answers: { ...ticket.answers, [QUESTION]: answered },
  };
  world.ledger.reached.add("two organisers edited the same person");
});

const LEFT_BEHIND: RuleInfo = {
  name: "A shared tablet shows nothing of the last helper once they sign out",
  severity: "critical",
  experience: "Whoever picks the tablet up next can go back to the participant list.",
};

/** Two helpers use one tablet in turn: the first lets someone in and signs out, and the second signs in on the same browser. */
export const shareTablet = Effect.fn("shareTablet")(function* (
  world: World,
  [first, second]: readonly StaffAccount[],
) {
  const [early, late] = heldTickets(world.ledger, "tasting");

  if (!first || !second || !early || !late) return;

  const tablet = yield* openBrowserPage(world, "The shared tablet");

  yield* signInAsHelper(world, tablet, first);
  yield* inTab(world, (tab) => grantHelperRole(world, tab, first));
  yield* checkInByHand(world, tablet, early);
  recordBrowserScan(world, first.givenName, early);
  yield* signOut(world, tablet);

  const isLeftBehind = yield* inBrowser(world, "Go back after signing out", async () => {
    await tablet.goBack();
    await tablet.waitForTimeout(2_000);

    return await tablet.getByRole("textbox", { name: "Search participants" }).isVisible();
  });

  if (isLeftBehind) {
    world.violations.push({
      rule: LEFT_BEHIND,
      found: `${first.givenName} signed out, and pressing Back showed the check-in page again`,
    });
  }

  yield* signInAsHelper(world, tablet, second);

  /** They have no role yet, so the first helper's access must not have stayed on the tablet. */
  yield* inBrowser(world, "Open the dashboard without a role", async () => {
    await tablet.goto(`${world.services.appUrl}/dashboard`);
    await tablet
      .getByText(/access/i)
      .first()
      .waitFor();
  });

  yield* inTab(world, (tab) => grantHelperRole(world, tab, second));
  yield* checkInByHand(world, tablet, late);
  recordBrowserScan(world, second.givenName, late);
  yield* note(world.ledger, `${first.givenName} and ${second.givenName} shared a tablet`);
  world.ledger.reached.add("two helpers used one tablet in turn");
}, Effect.scoped);

const CONTACT = "door@example.org";

/** An organiser changes who to contact about the conference while people arrive. */
export const changeContact = Effect.fn("changeContact")(function* (world: World) {
  yield* inTab(world, (tab) =>
    inBrowser(world, "Change an event's contact email", async () => {
      await openEventPage(world, tab, "conference", "/settings");
      await tab.getByRole("textbox", { name: "Contact email" }).fill(CONTACT);
      await saveField(tab);
    }),
  );

  const id = world.eventIds.get("conference");
  const stored = (yield* readTable(world.services, "events")).find(({ _id }) => _id === id);

  if (stored?.contactEmail !== CONTACT) {
    yield* reportProblem(world, "An organiser changed the contact email and it was not saved");
  }
});

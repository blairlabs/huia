import { Effect } from "effect";
import { inBrowser, inTab, openBrowserPage } from "./browser.ts";
import { recordBrowserScan } from "./doors.ts";
import { answerText } from "./finalState.ts";
import { heldTickets, note } from "./ledger.ts";
import {
  checkInByHand,
  grantHelperRole,
  openEditParticipant,
  signInAsHelper,
  signOut,
} from "./organizer.ts";
import type { RuleInfo } from "./rules.ts";
import type { StaffAccount } from "./services.ts";
import { readTable } from "./world.ts";
import type { World } from "./world.ts";

const OVERWRITTEN: RuleInfo = {
  name: "An organiser saving from an older page keeps a colleague's change, or is shown it beside the field",
  severity: "major",
  experience:
    "An allergy that one organiser wrote down disappears because a colleague, whose page was older, corrected a name.",
};

const QUESTION = "Dietary requirements";

const ALLERGY = "Allergic to nuts, called today";

/** What the organiser on the older page types over the answer their colleague has just saved. */
const GUESS = "Vegetarian";

/**
 * One organiser opens a participant to correct their name and answer. Before they save, a colleague saves a new answer for the same person.
 *
 * The older page should be shown the colleague's answer beside the field, take it with "Use theirs", and then save the name.
 */
export const editFromOlderPage = Effect.fn("editFromOlderPage")(function* (world: World) {
  const { tickets } = world.ledger;

  const ticket = heldTickets(world.ledger, "fair").find(
    ({ email }) => !email.includes(".browser@"),
  );

  if (!ticket) return;

  const name = `${ticket.name} Jr`;

  const isShown = yield* inTab(world, (older) =>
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
        const useTheirs = dialog.getByRole("button", { name: `Use their value for ${QUESTION}` });

        await dialog.getByRole("textbox", { name: "Name" }).fill(name);
        await dialog.getByRole("textbox", { name: QUESTION }).fill(GUESS);
        await dialog.getByRole("button", { name: "Save changes" }).click();

        const hasCallout = await Promise.race([
          dialog.waitFor({ state: "hidden" }).then(() => false),
          useTheirs.waitFor().then(() => true),
        ]);

        if (!hasCallout) return false;

        await dialog.getByRole("button", { name: "Save anyway" }).waitFor();
        await useTheirs.click();
        await dialog.getByRole("button", { name: "Save changes" }).click();
        await dialog.waitFor({ state: "hidden" });

        return true;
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

  if (!isShown || answered !== ALLERGY || stored?.attendeeName !== name) {
    world.violations.push({
      rule: OVERWRITTEN,
      found: `One organiser saved "${ALLERGY}" for ${ticket.email}, and another, whose page was older, then saved "${GUESS}" and a corrected name. ${isShown ? "They were shown the clash" : "Nobody was told"}, and what is stored is "${answered}" and "${stored?.attendeeName ?? "nobody"}"`,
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

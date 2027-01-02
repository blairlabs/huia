import { Effect } from "effect";
import { inBrowser, inTab } from "./browser.ts";
import { heldTickets } from "./ledger.ts";
import { openEventPage } from "./organizer.ts";
import { randomFor } from "./random.ts";
import { DASHBOARD_STEPS } from "./rules.ts";
import type { World } from "./world.ts";

/** How long the organiser looks at a page before the next one. */
const LOOKS_FOR_MS = 1_500;

/**
 * The organiser keeps the dashboard open through the rush, as they would on the day: the fair's participants, a search for someone who just registered, and the overview, over and over until the scope closes.
 *
 * @returns Never, or fails with `StoryError` when a page doesn't show what it should.
 */
export const watchDashboard = Effect.fn("watchDashboard")(function* (world: World) {
  const random = randomFor(world.seed, "dashboard watch");

  return yield* inTab(world, (tab) =>
    Effect.forever(
      Effect.gen(function* () {
        yield* inBrowser(world, DASHBOARD_STEPS.participants, async () => {
          await openEventPage(world, tab, "fair", "/participants");
          await tab.getByRole("row").nth(1).waitFor();
        });

        const someone = heldTickets(world.ledger, "fair").at(-1);

        if (someone) {
          yield* inBrowser(world, DASHBOARD_STEPS.search, async () => {
            await tab.getByRole("searchbox", { name: "Search participants" }).fill(someone.email);
            await tab.getByRole("row", { name: someone.email }).waitFor();
          });
        }

        yield* inBrowser(world, DASHBOARD_STEPS.overview, async () => {
          await tab.goto(`${world.services.appUrl}/dashboard`);
          await tab.getByText(world.events.fair.name).first().waitFor();
        });

        world.ledger.reached.add("the organiser watched the dashboard during the rush");
        yield* Effect.sleep(LOOKS_FOR_MS + random.int(0, 1_000));
      }),
    ),
  );
});

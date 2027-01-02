import { Clock, Effect } from "effect";
import type { Page } from "playwright-core";
import { inBrowser, openBrowserPage, typeCode } from "./browser.ts";
import { askAgain, askForCodeInBrowser, payInBrowser } from "./browserVisitor.ts";
import { note } from "./ledger.ts";
import type { RuleInfo } from "./rules.ts";
import { carryOn } from "./scenes.ts";
import { waitAskedFor } from "./visitor.ts";
import { StoryError, waitFor } from "./world.ts";
import type { World } from "./world.ts";

const LOCKED_OUT: RuleInfo = {
  name: "Someone who leaves the payment page can still pay",
  severity: "critical",
  experience:
    "Someone closes the payment page by mistake, starts again and is refused because of their own unfinished payment.",
};

const LONG_WAY_BACK: RuleInfo = {
  name: "Someone who leaves the payment page is soon back at it",
  severity: "major",
  experience:
    "Someone checks something before paying. What they typed is gone, or they have to wait a minute for another code.",
};

/** Longest that getting back may take someone who types at once. */
const SOON_MS = 20_000;

const EXITS = ["pressed Cancel", "pressed Back", "closed the tab"] as const;

type Exit = (typeof EXITS)[number];

const SUBMIT = "Continue to payment";

const fullName = (page: Page) => page.getByRole("textbox", { name: "Full name" });

/** Leaves the payment page and returns the page they go on with. */
const leave = async (page: Page, exit: Exit, eventUrl: string): Promise<Page> => {
  if (exit === "closed the tab") {
    const again = await page.context().newPage();

    await page.close();
    await again.goto(eventUrl);

    return again;
  }

  if (exit === "pressed Back") await page.goBack();
  else await page.getByRole("link", { name: "Cancel" }).click();

  await page.waitForURL((url) => url.pathname.startsWith("/events/"));

  return page;
};

/** Someone reaches the payment page in a real browser, leaves it and does whatever the pages ask for to get back and pay. */
const leaveAndReturn = Effect.fnUntraced(function* (world: World, exit: Exit) {
  const { slug, name: eventName } = world.events.workshop;
  const eventUrl = `${world.services.appUrl}/events/${slug}`;
  const name = `Bea ${exit.split(" ").at(-1) ?? ""}`;
  const email = `workshop.browser.${name.split(" ")[1]?.toLowerCase() ?? ""}@example.org`;
  const opened = yield* openBrowserPage(world, `Someone who ${exit} at payment`);

  const fillIn = (page: Page) =>
    inBrowser(world, "Fill in the registration form", async () => {
      await page.waitForLoadState("networkidle");

      if (!(await fullName(page).isVisible())) {
        await page.getByRole("button", { name: "Register" }).first().click();
        await fullName(page).waitFor();
      }

      const hasKept = (await fullName(page).inputValue()) === name;

      await fullName(page).fill(name);
      await page.getByRole("textbox", { name: "Email" }).fill(email);
      await page.getByRole("checkbox", { name: "Verified" }).waitFor();

      return hasKept;
    });

  /** Enters the newest of `count` emailed codes and returns what the page says if it doesn't open a payment page. */
  const enterCode = Effect.fnUntraced(function* (page: Page, count: number) {
    const code = yield* waitFor(`Verification email ${count} to ${email}`, () => {
      const codes = world.inbox.filter(
        ({ to, subject }) => to === email && subject.endsWith(`verification code for ${eventName}`),
      );

      return codes.length >= count ? codes.at(-1)?.subject.slice(0, 6) : undefined;
    });

    return yield* inBrowser(world, "Go on to the payment page", async () => {
      const refusal = page.getByText(/already in progress|try again/i).first();

      await typeCode(page, code);

      return await Promise.race([
        page.waitForURL(`${world.services.stripeUrl}/checkout/**`).then(() => null),
        refusal.waitFor().then(async () => await refusal.innerText()),
      ]);
    });
  });

  yield* inBrowser(world, "Open the registration form", () => opened.goto(eventUrl));
  yield* fillIn(opened);
  yield* askForCodeInBrowser(world, opened, "workshop", SUBMIT);

  const early = yield* enterCode(opened, 1);

  if (early !== null) {
    return yield* new StoryError({
      operation: "Go on to the payment page",
      reason: "Unexpected",
      message: `${email} was refused at first: "${early}"`,
    });
  }

  const leftAt = yield* Clock.currentTimeMillis;

  const page = yield* inBrowser(world, "Leave the payment page", () =>
    leave(opened, exit, eventUrl),
  );

  const hasKept = yield* fillIn(page);
  const told = yield* askAgain(world, page, SUBMIT);

  if (told !== null) {
    world.ledger.browserRefusals.shown += 1;
    yield* Effect.sleep(waitAskedFor(told) + 1_000);
    yield* askForCodeInBrowser(world, page, "workshop", SUBMIT);
  }

  const refused = yield* enterCode(page, 2);
  const tookMs = (yield* Clock.currentTimeMillis) - leftAt;
  const kept = `what they had typed was ${hasKept ? "still there" : "gone"}`;
  const wait = told === null ? "" : `, and they were told: "${told}"`;

  yield* note(world.ledger, `${email} ${exit} and was back after ${tookMs / 1000} s; ${kept}`);
  world.ledger.reached.add("people left the payment page and came back");

  if (refused !== null) {
    world.ledger.browserRefusals.shown += 1;
    world.violations.push({
      rule: LOCKED_OUT,
      found: `Someone ${exit} on the payment page, sent the form again and was told: "${refused}"`,
    });

    return;
  }

  if (tookMs > SOON_MS) {
    world.violations.push({
      rule: LONG_WAY_BACK,
      found: `Someone ${exit} on the payment page and needed ${Math.round(tookMs / 1000)} seconds to get back to it: ${kept}${wait}`,
    });
  }

  yield* payInBrowser(world, page, { event: "workshop", email, name });
  world.ledger.outcomes.set(`workshop ${exit}`, { event: "workshop", outcome: "registered" });
}, Effect.scoped);

/** Three people leave the payment page, each in another way, and come straight back. */
export const leavePaymentAndReturn = Effect.fn("leavePaymentAndReturn")(function* (world: World) {
  yield* Effect.forEach(EXITS, (exit) => carryOn(world)(leaveAndReturn(world, exit)), {
    concurrency: "unbounded",
    discard: true,
  });
});

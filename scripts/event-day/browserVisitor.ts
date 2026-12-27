import { Effect } from "effect";
import type { Page } from "playwright-core";
import { inBrowser, openBrowserPage, typeCode } from "./browser.ts";
import { MARKUP_NAME } from "./cast.ts";
import type { EventKey } from "./cast.ts";
import { causeOf, note } from "./ledger.ts";
import type { HeldTicket } from "./ledger.ts";
import type { RuleInfo } from "./rules.ts";
import { waitAskedFor } from "./visitor.ts";
import { StoryError, waitFor } from "./world.ts";
import type { Lingering, World } from "./world.ts";

const lastSegment = (url: string) => new URL(url).pathname.split("/").at(-1) ?? "";

const FAIR_ANSWERS = {
  "Dietary requirements": 'Vegetarian, no "mystery" soup',
  Workshop: "Pottery",
};

/** What the visitor in a browser answers at each event. At the conference they skip every question, which leaves the box unticked. */
const BROWSER_ANSWERS: Partial<Record<EventKey, HeldTicket["answers"]>> = {
  fair: FAIR_ANSWERS,
  conference: { "Photos of me are fine": "FALSE" },
};

const JOIN_WAITLIST = "Join waitlist";

/** Waits for either form and says whether it is the one for the waitlist. */
const isWaitlistShown = async (page: Page) => {
  const waitlist = page.getByRole("button", { name: JOIN_WAITLIST });

  await page
    .getByRole("button", { name: /^(Complete registration|Continue to payment)$/ })
    .or(waitlist)
    .first()
    .waitFor()
    .catch(async (cause: unknown) => {
      const shown = await page.locator("main").innerText();

      throw new StoryError({
        operation: "isWaitlistShown",
        reason: "TimedOut",
        message: `Neither form is there. The page shows: ${shown.replaceAll("\n", " / ")}`,
        cause,
      });
    });

  return await waitlist.isVisible();
};

/** Presses a form's button for a code. Returns what the page says when it refuses. */
const pressForCode = async (page: Page, button: string) => {
  const codeStep = page.getByRole("button", { name: "Verify email" });

  /** A refusal can stay on screen for longer than it asks people to wait, so those already read are marked. */
  const refusal = page
    .getByText(/Too many|Try again in|Wait \d+/)
    .and(page.locator(":not([data-read])"))
    .first();

  await page.getByRole("button", { name: button }).click();
  await codeStep.or(refusal).first().waitFor();

  if (await codeStep.isVisible()) return null;

  const message = await refusal.innerText();

  await refusal.evaluate((shown) => {
    shown.dataset.read = "";
  });

  return message;
};

/**
 * Presses a form's button until the app sends a code, waiting as long as the page says when it refuses.
 *
 * @returns Whether a code is on its way, or `false` when the last seat went meanwhile and the page shows the waitlist's form instead.
 */
export const askForCodeInBrowser = Effect.fnUntraced(function* (
  world: World,
  page: Page,
  event: EventKey,
  button: string,
) {
  for (let waits = 0; waits < 4; waits += 1) {
    const isFull = yield* inBrowser(world, "See whether the form is still there", () =>
      isWaitlistShown(page),
    );

    if (isFull && button !== JOIN_WAITLIST) return false;

    const message = yield* inBrowser(world, "Ask for a code in the form", () =>
      pressForCode(page, button),
    );

    if (message === null) return true;

    world.ledger.browserRefusals.shown += 1;
    world.ledger.refusals.push({
      step: "Ask for a verification code",
      message,
      cause: causeOf(message),
    });

    if (waits > 0) {
      const who = `the browser visitor at the ${event}`;

      world.ledger.waitsInVain.push({ event, who, message, waits, gaveUp: waits === 3 });
    }

    yield* Effect.sleep(61_000);
  }

  return yield* new StoryError({
    operation: "Ask for a code in the form",
    reason: "TimedOut",
    message: `The browser visitor at the ${event} was refused a code four times, a minute apart.`,
  });
});

const RELOADED: RuleInfo = {
  name: "Someone whose page reloads while they fetch their code can carry on",
  severity: "major",
  experience:
    "A phone reloads the page after a look at the mail app. The code they were sent no longer works, the form is empty and they have to wait for another code.",
};

/** Presses the button for a code once more, soon after an earlier code. Returns what the page says when it refuses. */
export const askAgain = (world: World, page: Page, submit: string) =>
  inBrowser(world, "Ask for another code", () => pressForCode(page, submit));

/** Waits as long as `message` says and asks for a code again. */
const waitForAnotherCode = Effect.fnUntraced(function* (
  world: World,
  page: Page,
  event: EventKey,
  submit: string,
  message: string,
) {
  world.ledger.browserRefusals.shown += 1;
  yield* Effect.sleep(waitAskedFor(message) + 1_000);
  yield* askForCodeInBrowser(world, page, event, submit);
});

/** The phone drops the page while its owner looks for the code, so it loads again. They fill the form in once more. Returns whether they had to ask for another code. */
const reloadAtCode = Effect.fnUntraced(function* (
  world: World,
  page: Page,
  fillInAgain: Effect.Effect<void, StoryError>,
  submit: string,
) {
  const codeStep = page.getByRole("button", { name: "Verify email" });

  const canCarryOn = yield* inBrowser(world, "Reload while waiting for the code", async () => {
    await page.reload();
    await page.waitForLoadState("networkidle");

    return await codeStep.isVisible();
  });

  world.ledger.reached.add("a phone reloaded the page while waiting for the code");

  if (canCarryOn) return false;

  yield* fillInAgain;

  const message = yield* askAgain(world, page, submit);

  if (message === null) return true;

  world.violations.push({
    rule: RELOADED,
    found: `A visitor on a phone filled the form in again and was told: "${message}"`,
  });
  yield* waitForAnotherCode(world, page, "conference", submit, message);

  return true;
});

/** Pays on the payment page and follows the link to the ticket. */
export const payInBrowser = Effect.fnUntraced(function* (
  world: World,
  page: Page,
  buyer: Pick<HeldTicket, "event" | "email" | "name">,
) {
  const { event, email } = buyer;
  const { priceCents: cents } = world.events[event];
  const sessionId = lastSegment(page.url());

  yield* inBrowser(world, "Pay on the payment page", async () => {
    await page.getByRole("button", { name: "Pay", exact: true }).click();
    await page
      .getByRole("link", { name: /ticket/i })
      .or(page.getByRole("button", { name: /ticket/i }))
      .first()
      .click();
    await page.waitForURL(/\/t\/[\w-]+/);
  });

  const accessToken = lastSegment(page.url());

  world.ledger.payments.push({ event, email, sessionId, cents });
  world.ledger.tickets.push({ ...buyer, answers: {}, accessToken, paidCents: cents });
});

/** Registers one person through the real pages: the form, the spam check, the emailed code and, for the dinner, the payment page. `formIsOpen` finishes once the form is on screen and partly filled in. The visitor at the conference is on a phone, whose browser loads the page again after they looked up the code in their mail app. */
export const registerInBrowser = Effect.fnUntraced(function* (
  world: World,
  event: EventKey,
  formIsOpen: Effect.Effect<unknown> = Effect.void,
) {
  const { slug, name: eventName } = world.events[event];
  const email = `${event}.browser@example.org`;
  const name = event === "fair" ? `${MARKUP_NAME} & Sons` : "Bea O'Browser";
  const isOnPhone = event === "conference";
  const answers = BROWSER_ANSWERS[event] ?? {};

  const page = yield* openBrowserPage(world, `Visitor in a browser at the ${event}`, undefined, {
    isOnPhone,
  });

  const fillIn = Effect.fnUntraced(function* (whenOpen: Effect.Effect<unknown>) {
    yield* inBrowser(world, "Open the registration form", async () => {
      await page.goto(`${world.services.appUrl}/events/${slug}`);
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Register" }).first().click();
      await page.getByRole("textbox", { name: "Full name" }).fill(name);
    });
    yield* whenOpen;
    yield* inBrowser(world, "Fill in the registration form", async () => {
      await page.getByRole("textbox", { name: "Email" }).fill(email);

      if (event === "fair") {
        await page
          .getByRole("textbox", { name: "Dietary requirements" })
          .fill(FAIR_ANSWERS["Dietary requirements"]);
        await page.getByRole("combobox", { name: "Workshop" }).click();
        await page.getByRole("option", { name: FAIR_ANSWERS.Workshop }).click();
      }

      /** The spam check starts by itself once someone types in the form. */
      await page.getByRole("checkbox", { name: "Verified" }).waitFor();
    });
  });

  const submit = event === "dinner" ? "Continue to payment" : "Complete registration";

  const codes = () =>
    world.inbox.filter(
      ({ to, subject }) => to === email && subject.endsWith(`verification code for ${eventName}`),
    );

  const joinedWaitlist = () => {
    world.ledger.waitlisted.push({ event, email });
    world.ledger.outcomes.set(`${event}-browser`, { event, outcome: "joined the waitlist" });
  };

  yield* fillIn(formIsOpen);

  /** The last seat may have gone while they were typing or waiting. */
  if (!(yield* askForCodeInBrowser(world, page, event, submit))) {
    yield* inBrowser(world, "Join the waitlist instead", async () => {
      await page.getByRole("textbox", { name: "Name" }).fill(name);
      await page.getByRole("textbox", { name: "Email" }).fill(email);
    });
    yield* askForCodeInBrowser(world, page, event, JOIN_WAITLIST);

    const waitlistCode = yield* waitFor("The browser visitor's waitlist email", () =>
      codes().at(-1),
    );

    yield* inBrowser(world, "Enter the emailed code", async () => {
      await typeCode(page, waitlistCode.subject.slice(0, 6));
      await page.getByRole("heading", { name: `Thanks, ${name}.` }).waitFor();
    });

    return joinedWaitlist();
  }

  const firstCode = yield* waitFor("The browser visitor's verification email", () => codes()[0]);

  const next = event === "dinner" ? `${world.services.stripeUrl}/checkout/**` : /\/t\/[\w-]+/;

  const enterCode = (code: string) =>
    inBrowser(world, "Enter the emailed code", async () => {
      /** On a phone, the page has a second copy of these words that nobody sees. */
      const full = page.getByText("This event is full").filter({ visible: true }).first();

      await typeCode(page, code);

      return await Promise.race([
        page.waitForURL(next).then(() => false),
        full.waitFor().then(() => true),
      ]).catch(async (cause: unknown) => {
        const shown = await page.locator("main").innerText();

        throw new StoryError({
          operation: "enterCode",
          reason: "TimedOut",
          message: `The page still showed: ${shown.replaceAll("\n", " / ")}`,
          cause,
        });
      });
    });

  const newestCode = waitFor("The browser visitor's next verification email", () =>
    codes().length > 1 ? codes().at(-1) : undefined,
  );

  /** If the page kept its place, the first code is still the one to enter. */
  const askedAgain = isOnPhone && (yield* reloadAtCode(world, page, fillIn(Effect.void), submit));

  const code = askedAgain ? yield* newestCode : firstCode;
  const isFull = yield* enterCode(code.subject.slice(0, 6));

  if (isFull) {
    yield* inBrowser(world, "Join the waitlist in the form", async () => {
      await page.getByRole("button", { name: "Join the waitlist" }).click();
      await page.getByRole("heading", { name: `Thanks, ${name}.` }).waitFor();
    });

    return joinedWaitlist();
  }

  if (event === "dinner") {
    yield* payInBrowser(world, page, { event, email, name });
    world.ledger.reached.add("a real browser paid for a ticket");
  } else {
    yield* inBrowser(world, "Get a ticket in the form", () => page.waitForURL(/\/t\/[\w-]+/));

    const accessToken = lastSegment(page.url());

    world.ledger.tickets.push({ event, email, name, answers, accessToken, paidCents: null });
  }

  world.ledger.outcomes.set(`${event}-browser`, { event, outcome: "registered" });
  world.ledger.reached.add("a real browser registered while the crowd was registering");
  yield* note(world.ledger, `${email} registered through the real pages`);
}, Effect.scoped);

const FORM_VANISHED: RuleInfo = {
  name: "What someone typed is still there when the last seat goes",
  severity: "major",
  experience:
    "Someone is typing when the event fills up. Their form vanishes with everything in it, and they start over to join the waitlist.",
};

const SLOW_TYPIST = "Tama Slowhand";

/** Someone who opened the form for the fair early is still typing when the last seat goes. */
export const typeUntilFull = Effect.fnUntraced(function* (world: World) {
  const page = yield* openBrowserPage(world, "A slow typist at the fair");

  yield* inBrowser(world, "Start filling in the form", async () => {
    await page.goto(`${world.services.appUrl}/events/${world.events.fair.slug}/register`);
    await page.getByRole("textbox", { name: "Full name" }).fill(SLOW_TYPIST);
    await page.getByRole("textbox", { name: "Email" }).fill("fair.slow@example.org");
  });

  const kept = yield* inBrowser(world, "See the fair fill up while typing", async () => {
    await page
      .getByText("This event is full")
      .filter({ visible: true })
      .first()
      .waitFor({ timeout: 180_000 });
    /** The other form has appeared by now, if there is one. */
    await page.waitForTimeout(1_000);

    const boxes = await page.getByRole("textbox").filter({ visible: true }).all();

    return await Promise.all(boxes.map(async (box) => await box.inputValue()));
  });

  if (!kept.includes(SLOW_TYPIST)) {
    world.violations.push({
      rule: FORM_VANISHED,
      found: `The fair filled up while someone was typing. The page now has ${kept.length} boxes to fill in, and their name is in none of them`,
    });
  }

  world.ledger.reached.add("the last seat went while someone was filling in the form");
}, Effect.scoped);

/** Opens a full event's page, where someone new must be told why they can't have a ticket and what they can do instead. */
export const readFullEventPage = Effect.fnUntraced(function* (world: World, event: EventKey) {
  const page = yield* openBrowserPage(world, `Late visitor at the ${event}`);

  yield* inBrowser(world, "Read that an event is full", async () => {
    await page.goto(`${world.services.appUrl}/events/${world.events[event].slug}`);
    await page.getByText("This event is full").first().waitFor();
    await page
      .getByRole("button", { name: /waitlist/i })
      .first()
      .waitFor();
  });
}, Effect.scoped);

/** Presses Cancel on the payment page in a real browser, which leads back to the event. */
export const cancelInBrowser = Effect.fnUntraced(function* (
  world: World,
  { person, sessionId, submissionKey }: Lingering,
) {
  const page = yield* openBrowserPage(world, `${person.id} at the payment page`);
  const { slug } = world.events.dinner;

  yield* inBrowser(world, "Cancel at payment", async () => {
    /** This person filled the form in without a browser, so their tab's memory of it is put back first. */
    await page.addInitScript(([key, value]) => sessionStorage.setItem(key, value), [
      `huia:checkout-attempt:${slug}`,
      submissionKey,
    ] as const);
    await page.goto(`${world.services.stripeUrl}/checkout/${sessionId}`);
    await page.getByRole("link", { name: "Cancel" }).click();
    await page.waitForURL(`${world.services.appUrl}/events/${slug}/**`);
  });
  world.ledger.cancelledPayments.push({ sessionId, email: person.email });
  world.ledger.outcomes.set(person.id, { event: person.event, outcome: "cancelled at payment" });
  world.ledger.reached.add("someone cancelled at payment");
  yield* inBrowser(world, "See the form again after cancelling at payment", () =>
    page.getByRole("textbox", { name: "Full name" }).waitFor(),
  );
}, Effect.scoped);

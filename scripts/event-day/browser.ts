/// <reference types="node" />
import { Data, Effect } from "effect";
import type { Browser, BrowserContext, Page, WebSocketRoute } from "playwright-core";
import { VERIFICATION_CODE_PATH } from "./client.ts";
import { timed } from "./ledger.ts";
import { StoryError } from "./world.ts";
import type { World } from "./world.ts";

/** Failure returned when no Chromium can be started. */
export class BrowserError extends Data.TaggedError("BrowserError")<{
  readonly operation: "launchBrowser";
  readonly reason: "LaunchFailed";
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Sends every name except this machine's to nowhere, so no page can reach the internet. */
const STAY_LOCAL = "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

const ACTION_TIMEOUT_MS = 15_000;

/**
 * Starts Playwright's Chromium, or Google Chrome when that is not installed, and closes it with the scope. Playwright's own Ctrl-C handler is off because it would exit before the services stop.
 *
 * @returns The browser, or `BrowserError` when neither can be started.
 */
export const launchBrowser = (args: readonly string[] = []) =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: async () => {
        const { chromium } = await import("playwright-core");

        const options = {
          args: [STAY_LOCAL, ...args],
          handleSIGINT: false,
          handleSIGTERM: false,
          handleSIGHUP: false,
        };

        try {
          return await chromium.launch(options);
        } catch {
          return await chromium.launch({ ...options, channel: "chrome" });
        }
      },
      catch: (cause) =>
        new BrowserError({
          operation: "launchBrowser",
          reason: "LaunchFailed",
          message: `No browser could be started: ${cause instanceof Error ? cause.message.split("\n")[0] : "unknown error"}. Run \`pnpm exec playwright-core install chromium\` or install Google Chrome, then retry.`,
          cause,
        }),
    }),
    (browser) => Effect.promise(() => browser.close()),
  );

/** Reports everything that goes wrong inside `context`'s pages as `who`'s problem. */
function watch(world: Pick<World, "ledger">, who: string, context: BrowserContext): void {
  const report = (text: string, page: Page | null | undefined) => {
    const { ledger } = world;
    const at = Math.round((Date.now() - ledger.startedAt) / 1000);
    const where = page ? new URL(page.url()).pathname : "a closed page";

    ledger.problems.push(`${who}, on ${where} at ${at} s: ${text}`);
  };

  context.on("weberror", (error) => report(`page error: ${error.error().message}`, error.page()));
  context.on("console", (message) => {
    if (message.type() !== "error") return;

    /** An action that refuses someone, or tells them to slow down, is logged as an error. Whether the page said so is a rule of its own. */
    const isRefusal =
      message.text().includes("status of 429") ||
      (message.text().includes("status of 400") &&
        message.location().url.endsWith(VERIFICATION_CODE_PATH)) ||
      /^\[CONVEX A\(.+ConvexError: /s.test(message.text());

    /** While its network is down, a browser logs every request it could not send. What the page says about it is a rule of its own. */
    if (message.text().includes("net::ERR_INTERNET_DISCONNECTED")) return;

    if (isRefusal) world.ledger.browserRefusals.sent += 1;
    else report(`console error: ${message.text().slice(0, 800)}`, message.page());
  });
  context.on("request", (request) => {
    const url = new URL(request.url());

    if (url.protocol.startsWith("http") && !LOCAL_HOSTS.has(url.hostname))
      report(`request to the internet: ${url.origin}`, null);
  });
}

/** Opens a separate browser profile for `who`, closed with the scope, whose page errors and internet requests are recorded. */
export const openBrowserPage = Effect.fn("openBrowserPage")(function* (
  world: Pick<World, "ledger" | "browser">,
  who: string,
  browser: Browser = world.browser,
  {
    isOnPhone = false,
    isInNewYork = false,
  }: { readonly isOnPhone?: boolean; readonly isInNewYork?: boolean } = {},
) {
  const context = yield* Effect.acquireRelease(
    Effect.promise(() =>
      browser.newContext({
        viewport: isOnPhone ? { width: 390, height: 844 } : { width: 1300, height: 1000 },
        isMobile: isOnPhone,
        hasTouch: isOnPhone,
        ...(isInNewYork
          ? { locale: "en-US", timezoneId: "America/New_York" }
          : { locale: "en-NZ" }),
        permissions: ["camera"],
        reducedMotion: "reduce",
      }),
    ),
    (opened) => Effect.promise(() => opened.close()),
  );

  context.setDefaultTimeout(ACTION_TIMEOUT_MS);
  watch(world, who, context);

  return yield* Effect.promise(() => context.newPage());
});

/**
 * Runs one thing a person does in a real browser, timing it as `step`.
 *
 * @returns What `work` resolves to, or fails with `StoryError` when a page never shows what it waits for.
 */
export function inBrowser<A>(
  world: World,
  step: string,
  act: () => Promise<A>,
): Effect.Effect<A, StoryError> {
  return Effect.tryPromise({
    try: act,
    catch: (cause) =>
      new StoryError({
        operation: step,
        reason: "Unexpected",
        message: `In the browser, "${step}" failed: ${cause instanceof Error ? cause.message.slice(0, 600) : "unknown error"}`,
        cause,
      }),
  }).pipe(timed(world.ledger, `Browser: ${step}`));
}

/** Lets a scene take `page`'s network away and give it back. Call it before the page loads, or its open connections stay up. */
export async function controlNetwork(page: Page) {
  const open = new Set<WebSocketRoute>();
  let isDown = false;

  /** Playwright's offline mode leaves open connections up, so the app's live connection is cut here. */
  await page.routeWebSocket(/\/api\/[^/]+\/sync$/, (socket) => {
    if (isDown) {
      void socket.close();

      return;
    }

    socket.connectToServer();
    open.add(socket);
  });

  return async (goDown: boolean) => {
    isDown = goDown;
    await page.context().setOffline(goDown);

    if (!goDown) return;

    await Promise.all([...open].map(async (socket) => await socket.close()));
    open.clear();
  };
}

/** Types a verification code into its one-character boxes, which take the focus when they appear. */
export async function typeCode(page: Page, code: string): Promise<void> {
  await page.getByRole("button", { name: "Verify email" }).waitFor();
  await page.keyboard.type(code, { delay: 20 });
}

/** Does `work` in a new tab of the organiser's browser, then closes it. */
export function inTab<A, E, R>(
  world: World,
  work: (tab: Page) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> {
  return Effect.acquireUseRelease(
    Effect.promise(() => world.dashboard.context().newPage()),
    work,
    (tab) => Effect.promise(() => tab.close()),
  );
}

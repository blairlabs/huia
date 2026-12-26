/// <reference types="node" />
import path from "node:path";
import { Console, Data, Effect, FileSystem, Schedule } from "effect";
import { Command } from "effect/cli";
import { FetchHttpClient, HttpClient } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { Browser, BrowserContextOptions, Page } from "playwright-core";
import { seedOrg, seedUsers } from "../convex/dev/seedFixtures.ts";
import { shouldNeverHappen } from "../shared/defects.ts";
import { exitWith, runCommandLine, runScript } from "./lib/cli.ts";
import { ROOT, readConvexTarget } from "./lib/convex.ts";
import { failWithErrno } from "./lib/errno.ts";
import { readSavedPorts } from "./lib/ports.ts";
import { runCommand } from "./lib/runCommand.ts";
import { localUrl, loopbackUrl } from "./lib/urls.ts";

type Screenshot = {
  name: string;
  route: string;
  theme: "light" | "dark";
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
  outputs: readonly string[];
  prepare?(page: Page): Effect.Effect<void, ScreenshotCaptureError>;
};

/** Loads Playwright only once the script needs a browser. Its bundled graceful-fs patches `fs` for the whole process when it loads, so a test that imports this script for `answers` would hand that patch to every later test file in its worker. */
const loadPlaywright = () => import("playwright-core");

const ANSWER_TIMEOUT = "2 seconds";
const READY_TIMEOUT = "3 minutes";
const READY_POLL_INTERVAL = "500 millis";
const STABLE_ATTEMPTS = 20;
const STABLE_INTERVAL = "250 millis";
const STOP_TIMEOUT = "10 seconds";

/** Failure returned when the local environment cannot produce screenshots: a cloud Convex target, no dev server, failed reset, no browser, or unwritable output. */
export class ScreenshotSetupError extends Data.TaggedError("ScreenshotSetupError")<{
  readonly operation:
    | "requireLocalTarget"
    | "startDevServer"
    | "resetDatabase"
    | "launchBrowser"
    | "writeOutputs";
  readonly reason:
    | "CloudTarget"
    | "DevServerNotReady"
    | "DatabaseResetFailed"
    | "BrowserLaunchFailed"
    | "OutputWriteFailed";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Failure returned when a page does not reach the state a screenshot needs. */
export class ScreenshotCaptureError extends Data.TaggedError("ScreenshotCaptureError")<{
  readonly operation: "normalizeSeedOrgAvatar" | "capture";
  readonly reason: "AvatarNotFound" | "Unstable";
  readonly shot?: string;
  readonly message: string;
  readonly cause?: unknown;
}> {}

const normalizeSeedOrgAvatar = Effect.fnUntraced(function* (page: Page) {
  const avatar = page
    .locator('[data-sidebar="sidebar"]')
    .getByRole("link", { name: seedOrg.name, exact: true })
    .locator('[data-slot="avatar-fallback"] canvas');

  yield* Effect.promise(() => avatar.waitFor({ state: "visible", timeout: 10_000 })).pipe(
    Effect.catchDefect((cause) =>
      Effect.flatMap(Effect.promise(loadPlaywright), ({ errors }) =>
        cause instanceof errors.TimeoutError
          ? Effect.fail(
              new ScreenshotCaptureError({
                operation: "normalizeSeedOrgAvatar",
                reason: "AvatarNotFound",
                message: `Could not find the ${seedOrg.name} sidebar fallback avatar for capture. Check that the seed organisation loaded and retry.`,
                cause,
              }),
            )
          : Effect.die(cause),
      ),
    ),
  );

  const cleared = yield* Effect.promise(() =>
    avatar.evaluate((canvas) => {
      if (!(canvas instanceof HTMLCanvasElement))
        throw new TypeError("Expected a fallback avatar canvas.");

      const context = canvas.getContext("2d");

      if (!context) return false;

      context.clearRect(0, 0, canvas.width, canvas.height);
      canvas.style.background =
        "radial-gradient(circle at 34% 28%, #67e8f9, #0e7490 44%, #082f49 70%, #070d15 96%)";

      return true;
    }),
  );

  if (!cleared) shouldNeverHappen("Could not clear the fallback avatar canvas for capture.");
});

const SCREENSHOTS: readonly Screenshot[] = [
  {
    name: "Organisation overview",
    route: "/dashboard",
    theme: "dark",
    viewport: { width: 1440, height: 980 },
    deviceScaleFactor: 2,
    outputs: ["docs/assets/huia-dashboard-dark.png", "site/src/assets/dashboard.png"],
    prepare: normalizeSeedOrgAvatar,
  },
];

/**
 * Check whether `url` answers with a success status within two seconds.
 *
 * @returns `false` when the request is refused, dropped, times out or gets a non-success status.
 * @throws {HttpClientError} As a defect, when `url` cannot be parsed.
 */
export const answers = Effect.fn("answers")(
  function* (url: string) {
    const client = (yield* HttpClient.HttpClient).pipe(HttpClient.withScope);
    const { status } = yield* client.get(url);

    return status >= 200 && status < 300;
  },
  Effect.scoped,
  Effect.timeoutOrElse({ duration: ANSWER_TIMEOUT, orElse: () => Effect.succeed(false) }),
  Effect.catchReason("HttpClientError", "TransportError", () => Effect.succeed(false)),
  Effect.orDie,
);

/**
 * Finds this checkout's dev server on the saved ports.
 *
 * @returns Its app URL, `undefined` when it is not running or not ready, or `PortStateError` when the saved ports cannot be read.
 */
const runningDevServer = Effect.fnUntraced(function* () {
  const { app, auth } = yield* readSavedPorts();

  if (app === undefined || auth === undefined) return undefined;

  const appUrl = localUrl(app);

  const ready =
    (yield* answers(`${appUrl}/@fs${ROOT}/package.json`)) &&
    (yield* answers(`${loopbackUrl(auth)}/health`));

  return ready ? appUrl : undefined;
});

/**
 * Starts a dev server in its own process group and waits until it is ready. Closing the scope stops the whole group, by force if it is still running after ten seconds.
 *
 * @returns Its app URL, `ScreenshotSetupError` when it exits or is not ready within three minutes, or `PortStateError` when the saved ports cannot be read.
 */
const startDevServer = Effect.fnUntraced(function* () {
  yield* Console.log("Starting the dev server…");
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const server = yield* spawner
    .spawn(
      ChildProcess.make(process.execPath, [path.join(ROOT, "scripts/dev.ts")], {
        cwd: ROOT,
        detached: true,
        forceKillAfter: STOP_TIMEOUT,
        stdin: "ignore",
        stdout: "ignore",
        stderr: "inherit",
      }),
    )
    .pipe(Effect.orDie);

  const appUrl = yield* runningDevServer().pipe(
    Effect.repeat({
      schedule: Schedule.spaced(READY_POLL_INTERVAL),
      until: (url) => url !== undefined,
    }),
    Effect.raceFirst(Effect.as(Effect.orDie(server.exitStatus), undefined)),
    Effect.timeoutOrElse({ duration: READY_TIMEOUT, orElse: () => Effect.undefined }),
  );

  if (appUrl === undefined) {
    return yield* new ScreenshotSetupError({
      operation: "startDevServer",
      reason: "DevServerNotReady",
      message: "The dev server did not become ready; run `pnpm dev` to see why.",
    });
  }

  return appUrl;
});

function databaseResetFailure(message: string, cause?: unknown) {
  return new ScreenshotSetupError({
    operation: "resetDatabase",
    reason: "DatabaseResetFailed",
    message,
    cause,
  });
}

const resetDatabase = Effect.fnUntraced(function* () {
  const { code, stdout } = yield* runCommand(
    process.execPath,
    [path.join(ROOT, "scripts/db.ts"), "reset"],
    { cwd: ROOT, onStderr: (chunk) => process.stderr.write(chunk) },
  ).pipe(
    Effect.catchTag("CommandSpawnError", (cause) =>
      Effect.fail(databaseResetFailure(`db:reset could not be started: ${cause.message}`, cause)),
    ),
  );

  yield* Effect.sync(() => process.stdout.write(stdout));

  if (code !== 0) {
    return yield* databaseResetFailure(
      `db:reset exited with ${code}. Check the output above and retry.`,
    );
  }
});

/**
 * Launches Chrome, closing it with the scope. Playwright's own Ctrl-C handler exits the process, which would skip stopping the dev server, so it is off.
 *
 * @returns The browser, or `ScreenshotSetupError` when Chrome cannot be launched.
 */
const launchBrowser = Effect.acquireRelease(
  Effect.tryPromise({
    try: async () => {
      const { chromium } = await loadPlaywright();

      return await chromium.launch({
        channel: "chrome",
        handleSIGINT: false,
        handleSIGTERM: false,
      });
    },
    catch: (cause) =>
      new ScreenshotSetupError({
        operation: "launchBrowser",
        reason: "BrowserLaunchFailed",
        message: `Chrome could not be launched: ${cause instanceof Error ? cause.message.split("\n")[0] : "unknown error"}. Install Google Chrome and retry.`,
        cause,
      }),
  }),
  (browser) => Effect.promise(() => browser.close()),
);

/** Opens a browser context that closes with the scope. */
function openContext(browser: Browser, options?: BrowserContextOptions) {
  return Effect.acquireRelease(
    Effect.promise(() => browser.newContext(options)),
    (context) => Effect.promise(() => context.close()),
  );
}

const signIn = Effect.fnUntraced(function* (browser: Browser, appUrl: string) {
  const context = yield* openContext(browser);

  return yield* Effect.promise(async () => {
    const page = await context.newPage();

    await page.goto(`${appUrl}/login`);
    await page.getByRole("button", { name: /^Continue with / }).click();
    await page.getByRole("button", { name: seedUsers.olivia.email }).click();
    await page.waitForURL(`${appUrl}/dashboard**`);

    return await context.storageState();
  });
}, Effect.scoped);

const capture = Effect.fnUntraced(function* (
  browser: Browser,
  appUrl: string,
  storageState: BrowserContextOptions["storageState"],
  shot: Screenshot,
) {
  const context = yield* openContext(browser, {
    storageState,
    viewport: shot.viewport,
    deviceScaleFactor: shot.deviceScaleFactor,
    colorScheme: shot.theme,
    reducedMotion: "reduce",
    locale: "en-NZ",
  });

  const page = yield* Effect.promise(async () => {
    await context.addInitScript((theme) => localStorage.setItem("theme", theme), shot.theme);

    const opened = await context.newPage();

    await opened.goto(`${appUrl}${shot.route}`);
    await opened.waitForLoadState("networkidle");
    await opened.locator("[data-slot=skeleton]").first().waitFor({ state: "detached" });

    await opened.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));

      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

      performance.now = () => 0;
      document.documentElement.setAttribute("class", document.documentElement.className);
    });

    return opened;
  });

  if (shot.prepare) yield* shot.prepare(page);

  let previous: Buffer | undefined;

  for (let attempt = 0; attempt < STABLE_ATTEMPTS; attempt += 1) {
    const image = yield* Effect.promise(() =>
      page.screenshot({ animations: "disabled", caret: "hide" }),
    );

    if (previous?.equals(image)) return image;

    previous = image;
    yield* Effect.sleep(STABLE_INTERVAL);
  }

  return yield* new ScreenshotCaptureError({
    operation: "capture",
    reason: "Unstable",
    shot: shot.name,
    message: `${shot.name} kept changing between captures. Check for animations or live data on ${shot.route} and retry.`,
  });
}, Effect.scoped);

/**
 * Writes `image` to each of the shot's outputs. It cannot be interrupted, because Node empties a file before writing it.
 *
 * @returns Nothing, or `ScreenshotSetupError` when an output cannot be written.
 */
const writeOutputs = Effect.fnUntraced(function* (shot: Screenshot, image: Buffer) {
  const fs = yield* FileSystem.FileSystem;

  for (const output of shot.outputs) {
    const file = path.join(ROOT, output);

    yield* fs.makeDirectory(path.dirname(file), { recursive: true }).pipe(
      Effect.andThen(fs.writeFile(file, image)),
      Effect.catchTag(
        "PlatformError",
        failWithErrno(
          ({ errorCode, cause }) =>
            new ScreenshotSetupError({
              operation: "writeOutputs",
              reason: "OutputWriteFailed",
              message: `${output} could not be written (${errorCode ?? "unknown error"}). Fix the directory permissions and retry.`,
              cause,
            }),
        ),
      ),
    );

    yield* Console.log(`${shot.name} → ${output}`);
  }
}, Effect.uninterruptible);

const captureAll = Effect.fnUntraced(function* (appUrl: string) {
  const browser = yield* launchBrowser;

  yield* resetDatabase();
  const storageState = yield* signIn(browser, appUrl);

  for (const shot of SCREENSHOTS) {
    const image = yield* capture(browser, appUrl, storageState, shot);

    yield* writeOutputs(shot, image);
  }
}, Effect.scoped);

const screenshots = Command.make(
  "screenshots",
  {},
  Effect.fnUntraced(function* () {
    const target = yield* readConvexTarget();

    if (target.kind !== "local") {
      return yield* new ScreenshotSetupError({
        operation: "requireLocalTarget",
        reason: "CloudTarget",
        message: "pnpm screenshots only runs against a local Convex backend.",
      });
    }

    const running = yield* runningDevServer();

    if (running !== undefined) yield* Console.log(`Reusing the dev server at ${running}.`);

    yield* captureAll(running ?? (yield* startDevServer()));
  }, Effect.scoped),
).pipe(Command.withDescription("Capture the app screenshots used in the docs and on the site."));

if (import.meta.main) {
  runScript(
    runCommandLine(screenshots).pipe(
      Effect.catchTags({
        ScreenshotSetupError: exitWith(1),
        ScreenshotCaptureError: exitWith(1),
        PortStateError: exitWith(1),
      }),
      Effect.provide(FetchHttpClient.layer),
    ),
  );
}

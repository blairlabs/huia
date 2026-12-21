/// <reference types="node" />
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Data, Result } from "effect";
import { chromium, errors } from "playwright-core";
import type { Browser, BrowserContextOptions, Page } from "playwright-core";
import { seedOrg, seedUsers } from "../convex/dev/seedFixtures.ts";
import { shouldNeverHappen } from "../shared/defects.ts";
import { ROOT, readConvexTarget } from "./lib/convex.ts";
import { errnoCode } from "./lib/errno.ts";
import { isNetworkFailure } from "./lib/fetchFailure.ts";
import { readSavedPorts } from "./lib/ports.ts";
import type { PortStateError } from "./lib/ports.ts";
import { runCommand } from "./lib/runCommand.ts";
import { runScriptEffect } from "./lib/runScriptEffect.ts";
import { localUrl, loopbackUrl } from "./lib/urls.ts";

type Screenshot = {
  name: string;
  route: string;
  theme: "light" | "dark";
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
  outputs: readonly string[];
  prepare?(page: Page): Promise<Result.Result<void, ScreenshotCaptureError>>;
};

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

const READY_TIMEOUT_MS = 180_000;
const STABLE_ATTEMPTS = 20;
const STOP_TIMEOUT_MS = 10_000;

type DevServer = { appUrl: string; stop(): Promise<void> };

/** Failure returned when the local environment cannot produce screenshots: no dev server, failed reset, no browser, or unwritable output. */
export class ScreenshotSetupError extends Data.TaggedError("ScreenshotSetupError")<{
  readonly operation: "startDevServer" | "resetDatabase" | "launchBrowser" | "writeOutputs";
  readonly reason:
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

type ScreenshotError = ScreenshotSetupError | ScreenshotCaptureError | PortStateError;

async function normalizeSeedOrgAvatar(
  page: Page,
): Promise<Result.Result<void, ScreenshotCaptureError>> {
  const avatar = page
    .locator('[data-sidebar="sidebar"]')
    .getByRole("link", { name: seedOrg.name, exact: true })
    .locator('[data-slot="avatar-fallback"] canvas');

  try {
    await avatar.waitFor({ state: "visible", timeout: 10_000 });
  } catch (cause) {
    if (!(cause instanceof errors.TimeoutError)) throw cause;

    return Result.fail(
      new ScreenshotCaptureError({
        operation: "normalizeSeedOrgAvatar",
        reason: "AvatarNotFound",
        message: `Could not find the ${seedOrg.name} sidebar fallback avatar for capture. Check that the seed organisation loaded and retry.`,
        cause,
      }),
    );
  }

  const cleared = await avatar.evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement))
      throw new TypeError("Expected a fallback avatar canvas.");

    const context = canvas.getContext("2d");

    if (!context) return false;

    context.clearRect(0, 0, canvas.width, canvas.height);
    canvas.style.background =
      "radial-gradient(circle at 34% 28%, #67e8f9, #0e7490 44%, #082f49 70%, #070d15 96%)";

    return true;
  });

  if (!cleared) shouldNeverHappen("Could not clear the fallback avatar canvas for capture.");

  return Result.succeed(undefined);
}

/**
 * Check whether `url` answers with a success status within two seconds.
 *
 * @returns `false` when the request is refused, dropped, times out or gets a non-success status.
 * @throws {unknown} Any fetch failure that is not a network failure, which is a defect.
 */
export async function answers(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });

    return response.ok;
  } catch (cause) {
    if (isNetworkFailure(cause)) return false;
    throw cause;
  }
}

async function runningDevServer(): Promise<Result.Result<string | undefined, PortStateError>> {
  const saved = await runScriptEffect(readSavedPorts());

  if (Result.isFailure(saved)) return Result.fail(saved.failure);
  const { app, auth } = saved.success;

  if (app === undefined || auth === undefined) return Result.succeed(undefined);

  const appUrl = localUrl(app);
  const ownsApp = await answers(`${appUrl}/@fs${ROOT}/package.json`);
  const ready = ownsApp && (await answers(`${loopbackUrl(auth)}/health`));

  return Result.succeed(ready ? appUrl : undefined);
}

function signalGroup(child: ChildProcess, signal: NodeJS.Signals) {
  if (child.pid === undefined || child.exitCode !== null) return;

  try {
    process.kill(-child.pid, signal);
  } catch (cause) {
    const code = errnoCode(cause);

    if (code !== "ESRCH" && code !== "EPERM") throw cause;
  }
}

async function startDevServer(): Promise<Result.Result<DevServer, ScreenshotError>> {
  console.log("Starting the dev server…");

  const child = spawn(process.execPath, [path.join(ROOT, "scripts/dev.ts")], {
    cwd: ROOT,
    detached: true,
    stdio: ["ignore", "ignore", "inherit"],
  });

  const exited = once(child, "exit");

  const stop = async () => {
    signalGroup(child, "SIGTERM");
    await Promise.race([exited, sleep(STOP_TIMEOUT_MS)]);
    signalGroup(child, "SIGKILL");
  };

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => void stop().finally(() => process.exit(1)));
  }

  const deadline = Date.now() + READY_TIMEOUT_MS;

  try {
    while (Date.now() < deadline && child.exitCode === null) {
      const running = await runningDevServer();

      if (Result.isFailure(running)) {
        await stop();

        return Result.fail(running.failure);
      }

      if (running.success) return Result.succeed({ appUrl: running.success, stop });
      await sleep(500);
    }
  } catch (defect) {
    await stop();
    throw defect;
  }

  await stop();

  return Result.fail(
    new ScreenshotSetupError({
      operation: "startDevServer",
      reason: "DevServerNotReady",
      message: "The dev server did not become ready; run `pnpm dev` to see why.",
    }),
  );
}

async function resetDatabase(): Promise<Result.Result<void, ScreenshotSetupError>> {
  const result = await runScriptEffect(
    runCommand(process.execPath, [path.join(ROOT, "scripts/db.ts"), "reset"], {
      cwd: ROOT,
      onStderr: (chunk) => process.stderr.write(chunk),
    }),
  );

  if (Result.isFailure(result)) {
    return Result.fail(
      new ScreenshotSetupError({
        operation: "resetDatabase",
        reason: "DatabaseResetFailed",
        message: `db:reset could not be started: ${result.failure.message}`,
        cause: result.failure,
      }),
    );
  }

  const { code, stdout } = result.success;

  process.stdout.write(stdout);

  if (code !== 0) {
    return Result.fail(
      new ScreenshotSetupError({
        operation: "resetDatabase",
        reason: "DatabaseResetFailed",
        message: `db:reset exited with ${code}. Check the output above and retry.`,
      }),
    );
  }

  return Result.succeed(undefined);
}

async function signIn(browser: Browser, appUrl: string) {
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto(`${appUrl}/login`);
  await page.getByRole("button", { name: /^Continue with / }).click();
  await page.getByRole("button", { name: seedUsers.olivia.email }).click();
  await page.waitForURL(`${appUrl}/dashboard**`);

  const state = await context.storageState();
  await context.close();

  return state;
}

async function capture(
  browser: Browser,
  appUrl: string,
  storageState: BrowserContextOptions["storageState"],
  shot: Screenshot,
): Promise<Result.Result<Buffer, ScreenshotCaptureError>> {
  const context = await browser.newContext({
    storageState,
    viewport: shot.viewport,
    deviceScaleFactor: shot.deviceScaleFactor,
    colorScheme: shot.theme,
    reducedMotion: "reduce",
    locale: "en-NZ",
  });

  try {
    await context.addInitScript((theme) => localStorage.setItem("theme", theme), shot.theme);

    const page = await context.newPage();

    await page.goto(`${appUrl}${shot.route}`);
    await page.waitForLoadState("networkidle");
    await page.locator("[data-slot=skeleton]").first().waitFor({ state: "detached" });

    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));

      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

      performance.now = () => 0;
      document.documentElement.setAttribute("class", document.documentElement.className);
    });

    const prepared = await shot.prepare?.(page);

    if (prepared !== undefined && Result.isFailure(prepared)) return Result.fail(prepared.failure);

    let previous: Buffer | undefined;

    for (let attempt = 0; attempt < STABLE_ATTEMPTS; attempt += 1) {
      const image = await page.screenshot({ animations: "disabled", caret: "hide" });

      if (previous?.equals(image)) return Result.succeed(image);

      previous = image;
      await sleep(250);
    }

    return Result.fail(
      new ScreenshotCaptureError({
        operation: "capture",
        reason: "Unstable",
        shot: shot.name,
        message: `${shot.name} kept changing between captures. Check for animations or live data on ${shot.route} and retry.`,
      }),
    );
  } finally {
    await context.close();
  }
}

function writeOutputs(shot: Screenshot, image: Buffer): Result.Result<void, ScreenshotSetupError> {
  for (const output of shot.outputs) {
    const file = path.join(ROOT, output);

    try {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, image);
    } catch (cause) {
      return Result.fail(
        new ScreenshotSetupError({
          operation: "writeOutputs",
          reason: "OutputWriteFailed",
          message: `${output} could not be written (${errnoCode(cause) ?? "unknown error"}). Fix the directory permissions and retry.`,
          cause,
        }),
      );
    }

    console.log(`${shot.name} → ${output}`);
  }

  return Result.succeed(undefined);
}

async function captureAll(appUrl: string): Promise<Result.Result<void, ScreenshotError>> {
  let browser: Browser;

  try {
    browser = await chromium.launch({ channel: "chrome" });
  } catch (cause) {
    return Result.fail(
      new ScreenshotSetupError({
        operation: "launchBrowser",
        reason: "BrowserLaunchFailed",
        message: `Chrome could not be launched: ${cause instanceof Error ? cause.message.split("\n")[0] : "unknown error"}. Install Google Chrome and retry.`,
        cause,
      }),
    );
  }

  try {
    const reset = await resetDatabase();

    if (Result.isFailure(reset)) return Result.fail(reset.failure);
    const storageState = await signIn(browser, appUrl);

    for (const shot of SCREENSHOTS) {
      const image = await capture(browser, appUrl, storageState, shot);

      if (Result.isFailure(image)) return Result.fail(image.failure);
      const written = writeOutputs(shot, image.success);

      if (Result.isFailure(written)) return Result.fail(written.failure);
    }

    return Result.succeed(undefined);
  } finally {
    await browser.close();
  }
}

function reportFailure(message: string): number {
  console.error(message);

  return 1;
}

async function main(): Promise<number> {
  const target = Result.getOrThrow(await runScriptEffect(readConvexTarget()));

  if (target.kind !== "local") {
    return reportFailure("pnpm screenshots only runs against a local Convex backend.");
  }

  const reused = await runningDevServer();

  if (Result.isFailure(reused)) return reportFailure(reused.failure.message);

  if (reused.success) console.log(`Reusing the dev server at ${reused.success}.`);

  const started: Result.Result<DevServer, ScreenshotError> = reused.success
    ? Result.succeed({ appUrl: reused.success, stop: async () => {} })
    : await startDevServer();

  if (Result.isFailure(started)) return reportFailure(started.failure.message);

  try {
    const captured = await captureAll(started.success.appUrl);

    return Result.isFailure(captured) ? reportFailure(captured.failure.message) : 0;
  } finally {
    await started.success.stop();
  }
}

if (import.meta.main) {
  process.exitCode = await main();
}

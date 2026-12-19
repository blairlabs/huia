/// <reference types="node" />
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Result } from "effect";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { seedOrg, seedUsers } from "../convex/dev/seedFixtures.ts";
import { exitOnError } from "./lib/cli.ts";
import { ROOT, readConvexTarget } from "./lib/convex.ts";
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
  prepare?(page: Page): Promise<void>;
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

async function normalizeSeedOrgAvatar(page: Page): Promise<void> {
  const avatar = page
    .locator('[data-sidebar="sidebar"]')
    .getByRole("link", { name: seedOrg.name, exact: true })
    .locator('[data-slot="avatar-fallback"] canvas');

  await avatar.waitFor({ state: "visible", timeout: 10_000 }).catch((cause: unknown) => {
    throw new Error(`Could not find the ${seedOrg.name} sidebar fallback avatar for capture.`, {
      cause,
    });
  });

  await avatar.evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement))
      throw new TypeError("Expected a fallback avatar canvas.");

    const context = canvas.getContext("2d");

    if (!context) throw new Error("Could not clear the fallback avatar canvas for capture.");

    context.clearRect(0, 0, canvas.width, canvas.height);
    canvas.style.background =
      "radial-gradient(circle at 34% 28%, #67e8f9, #0e7490 44%, #082f49 70%, #070d15 96%)";
  });
}

async function answers(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });

    return response.ok;
  } catch {
    return false;
  }
}

async function runningDevServer(): Promise<string | undefined> {
  const { app, auth } = Result.getOrThrow(readSavedPorts());

  if (app === undefined || auth === undefined) return undefined;

  const appUrl = localUrl(app);
  const ownsApp = await answers(`${appUrl}/@fs${ROOT}/package.json`);
  const ready = ownsApp && (await answers(`${loopbackUrl(auth)}/health`));

  return ready ? appUrl : undefined;
}

function signalGroup(child: ChildProcess, signal: NodeJS.Signals) {
  if (child.pid === undefined || child.exitCode !== null) return;

  try {
    process.kill(-child.pid, signal);
  } catch {}
}

async function startDevServer(): Promise<DevServer> {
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

  while (Date.now() < deadline && child.exitCode === null) {
    const appUrl = await runningDevServer();

    if (appUrl) return { appUrl, stop };
    await sleep(500);
  }

  await stop();
  throw new Error("The dev server did not become ready; run `pnpm dev` to see why.");
}

async function resetDatabase(): Promise<void> {
  const result = await runCommand(process.execPath, [path.join(ROOT, "scripts/db.ts"), "reset"], {
    cwd: ROOT,
    onStderr: (chunk) => process.stderr.write(chunk),
  });

  if (Result.isFailure(result)) throw result.failure;
  const { code, stdout } = result.success;

  process.stdout.write(stdout);

  if (code !== 0) throw new Error(`db:reset exited with ${code}`);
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
): Promise<Buffer> {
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

    await shot.prepare?.(page);

    let previous: Buffer | undefined;

    for (let attempt = 0; attempt < STABLE_ATTEMPTS; attempt += 1) {
      const image = await page.screenshot({ animations: "disabled", caret: "hide" });

      if (previous?.equals(image)) return image;

      previous = image;
      await sleep(250);
    }

    throw new Error(`${shot.name} kept changing between captures.`);
  } finally {
    await context.close();
  }
}

async function main() {
  if (readConvexTarget().kind !== "local") {
    throw new Error("pnpm screenshots only runs against a local Convex backend.");
  }

  const reusedUrl = await runningDevServer();

  if (reusedUrl) console.log(`Reusing the dev server at ${reusedUrl}.`);

  const server: DevServer = reusedUrl
    ? { appUrl: reusedUrl, stop: async () => {} }
    : await startDevServer();

  let browser: Browser | undefined;

  try {
    browser = await chromium.launch({ channel: "chrome" });
    await resetDatabase();

    const storageState = await signIn(browser, server.appUrl);

    for (const shot of SCREENSHOTS) {
      const image = await capture(browser, server.appUrl, storageState, shot);

      for (const output of shot.outputs) {
        const file = path.join(ROOT, output);

        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, image);
        console.log(`${shot.name} → ${output}`);
      }
    }
  } finally {
    await browser?.close();
    await server.stop();
  }
}

main().catch(exitOnError);

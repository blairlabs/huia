/// <reference types="node" />
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import path from "node:path";
import { Console, Data, Effect, FileSystem, Schedule } from "effect";
import { HttpBody, HttpClient } from "effect/http";
import {
  STRIPE_EMULATOR_STATE_FILE_ENV,
  STRIPE_EMULATOR_WEBHOOK_PORT_ENV,
} from "../emulators/stripe/config.ts";
import { CONVEX_BIN, ROOT, readConvexTarget } from "../lib/convex.ts";
import { appService } from "../lib/devServices.ts";
import { localAuthService } from "../lib/localAuth.ts";
import { allocatePorts, portOf } from "../lib/ports.ts";
import { acquireProcessGroup } from "../lib/processes.ts";
import { runCommand } from "../lib/runCommand.ts";
import { stripeEmulatorService } from "../lib/stripeEmulator.ts";
import { LOOPBACK_HOST, loopbackUrl } from "../lib/urls.ts";
import { openStripeLine, openWebhookLine } from "./stripeLine.ts";
import type { StripeTrouble } from "./stripeLine.ts";

const BINARIES = path.join(homedir(), ".cache/convex/binaries");

/** Kept between runs, so only the first one waits for dependencies to be prepared. */
const VITE_CACHE_DIR = path.join(ROOT, "node_modules/.vite-event-day");

/** The production build the simulation serves. It stays inside the repository, where its server finds the installed packages. */
const BUILD_DIR = path.join(VITE_CACHE_DIR, "build");

const VITE_PLUS = path.join(ROOT, "node_modules/.bin/vp");

const STRIPE_LINE = "stripeLine";
const WEBHOOK_LINE = "webhookLine";

const INSTANCE = "huia-event-day";
const READY_TIMEOUT = "1 minute";

/** Failure returned when the simulation's own services cannot be started. */
export class EventDayServiceError extends Data.TaggedError("EventDayServiceError")<{
  readonly operation: "requireLocalTarget" | "findBackend" | "configureBackend" | "startServices";
  readonly reason: "CloudTarget" | "BackendNotInstalled" | "CommandFailed" | "NotReady";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Someone who can sign in to the dashboard through the local sign-in issuer. */
export type StaffAccount = {
  readonly subject: string;
  readonly email: string;
  readonly givenName: string;
  readonly familyName: string;
};

/** Where one run's private copy of Huia is listening. */
export type EventDayServices = {
  readonly appUrl: string;
  readonly convexUrl: string;
  readonly siteUrl: string;
  readonly stripeUrl: string;
  readonly stripeStateFile: string;
  /** Buyers and payments for which Huia finds Stripe slow or out of reach. */
  readonly stripeTrouble: Map<string, StripeTrouble>;
  /** Milliseconds to hold back the webhooks about a payment session. */
  readonly webhookDelays: Map<string, number>;
  readonly adminKey: string;
  readonly admin: { readonly email: string; readonly password: string };
};

/** The caller's environment without anything that could point the Convex CLI at another deployment or send requests through a proxy, and with `CI` set because that turns the CLI's error reports to Sentry off. */
function isolatedEnv(): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !/^(?:CONVEX_|VERCEL$|(?:https?|all|no)_proxy$)/i.test(name),
      ),
    ),
    CI: "1",
  };
}

const commandFailed = (what: string, output: string) =>
  new EventDayServiceError({
    operation: "configureBackend",
    reason: "CommandFailed",
    message: `${what} failed: ${output.trim().slice(-2_000) || "it printed nothing"}. Fix the cause and run the simulation again.`,
  });

const run = Effect.fnUntraced(function* (
  what: string,
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = isolatedEnv(),
) {
  const { code, stdout, stderr } = yield* runCommand(command, args, { cwd: ROOT, env }).pipe(
    Effect.catchTag("CommandSpawnError", ({ message }) =>
      Effect.fail(commandFailed(what, message)),
    ),
  );

  return code === 0 ? stdout : yield* commandFailed(what, `${stdout}\n${stderr}`);
});

/** Finds the newest Convex backend binary that `pnpm dev` has downloaded, so the simulation never downloads anything. */
const findBackend = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const versions = yield* Effect.orElseSucceed(fs.readDirectory(BINARIES), () => []);
  const newest = versions.toSorted((a, b) => a.localeCompare(b)).at(-1);

  if (newest !== undefined) return path.join(BINARIES, newest, "convex-local-backend");

  return yield* new EventDayServiceError({
    operation: "findBackend",
    reason: "BackendNotInstalled",
    message: `No local Convex backend was found in ${BINARIES}. Run \`pnpm dev\` once to download it, then retry.`,
  });
});

/** Refuses to run in a checkout that targets a cloud deployment, as `pnpm db:reset` does. */
const requireLocalTarget = Effect.gen(function* () {
  const target = yield* readConvexTarget();

  if (target.kind === "local") return;

  return yield* new EventDayServiceError({
    operation: "requireLocalTarget",
    reason: "CloudTarget",
    message: `pnpm e2e:event-day only runs in a checkout set up for a local Convex backend; this one targets ${target.deployment}.`,
  });
});

const waitUntilReady = (name: string, url: string) =>
  HttpClient.get(url).pipe(
    Effect.timeout("5 seconds"),
    Effect.retry(Schedule.spaced("200 millis")),
    Effect.timeout(READY_TIMEOUT),
    Effect.catchTags({
      TimeoutError: () => Effect.fail(notReady(name)),
      HttpClientError: () => Effect.fail(notReady(name)),
    }),
  );

const notReady = (name: string) =>
  new EventDayServiceError({
    operation: "startServices",
    reason: "NotReady",
    message: `${name} did not answer within a minute. Read the service log printed above, then retry.`,
  });

/**
 * Starts a private copy of Huia: a Convex backend with an empty database, the sign-in issuer, the Stripe emulator and the app, each on a free port with its files in `directory`. Closing the scope stops them all.
 *
 * It never uses the backend or database that `pnpm dev` runs. Output goes to the surrounding `Console`.
 *
 * @returns The addresses and the first admin, and `stopped`, which finishes when a service exits early. Fails with `EventDayServiceError` for a cloud target, a missing backend or a service that does not start.
 */
export const startServices = Effect.fn("startServices")(function* (
  directory: string,
  staff: readonly StaffAccount[],
) {
  yield* requireLocalTarget;
  const fs = yield* FileSystem.FileSystem;
  const backend = yield* findBackend;
  const file = (name: string) => path.join(directory, name);

  const ports = yield* allocatePorts(
    [
      { name: "convex", preferredPort: 43_210 },
      { name: "convexSite", preferredPort: 43_310 },
      { name: appService.name, preferredPort: 43_410 },
      { name: localAuthService.name, preferredPort: 43_510 },
      { name: stripeEmulatorService.name, preferredPort: 43_610 },
      { name: STRIPE_LINE, preferredPort: 43_710 },
      { name: WEBHOOK_LINE, preferredPort: 43_810 },
    ],
    file("ports.json"),
  );

  const convexUrl = loopbackUrl(portOf(ports, "convex"));
  const siteUrl = loopbackUrl(portOf(ports, "convexSite"));
  const appUrl = appService.readyUrl(ports);
  const secret = randomBytes(32).toString("hex");
  const instance = ["--instance-name", INSTANCE, "--instance-secret", secret];
  const stripeStateFile = file("stripe.json");
  const group = yield* acquireProcessGroup();

  yield* Effect.orDie(fs.makeDirectory(file("storage"), { recursive: true }));
  yield* Effect.orDie(fs.writeFileString(file("staff.json"), JSON.stringify({ accounts: staff })));

  yield* group.start({
    name: "convex",
    command: backend,
    args: [
      "--port",
      String(portOf(ports, "convex")),
      "--site-proxy-port",
      String(portOf(ports, "convexSite")),
      ...instance,
      "--local-storage",
      file("storage"),
      "--disable-beacon",
      file("db.sqlite3"),
    ],
    env: { ...isolatedEnv(), RUST_LOG: "off" },
    cwd: directory,
  });

  const adminKey = (yield* run("Making the backend's admin key", backend, [
    "keygen",
    "admin-key",
    ...instance,
  ])).trim();

  yield* waitUntilReady("The Convex backend", `${convexUrl}/version`);

  const settings = {
    ...appService.convexEnv?.(ports),
    ...localAuthService.convexEnv?.(ports),
    ...stripeEmulatorService.convexEnv?.(ports),
    STRIPE_API_BASE_URL: loopbackUrl(portOf(ports, STRIPE_LINE)),
  };

  const stripeUrl = loopbackUrl(portOf(ports, stripeEmulatorService.name));
  const stripeTrouble = yield* openStripeLine(portOf(ports, STRIPE_LINE), stripeUrl);
  const webhookDelays = yield* openWebhookLine(portOf(ports, WEBHOOK_LINE), siteUrl);

  yield* HttpClient.post(`${convexUrl}/api/v1/update_environment_variables`, {
    headers: { Authorization: `Convex ${adminKey}` },
    body: HttpBody.jsonUnsafe({
      changes: Object.entries(settings).map(([name, value]) => ({ name, value })),
    }),
  }).pipe(
    Effect.filterOrFail(
      ({ status }) => status === 200,
      ({ status }) => commandFailed("Setting the backend's environment", `HTTP ${status}`),
    ),
    Effect.catchTag("HttpClientError", ({ message }) =>
      Effect.fail(commandFailed("Setting the backend's environment", message)),
    ),
  );

  const envFile = file("convex.env");
  yield* Effect.orDie(
    fs.writeFileString(
      envFile,
      `CONVEX_SELF_HOSTED_URL=${convexUrl}\nCONVEX_SELF_HOSTED_ADMIN_KEY=${adminKey}\n`,
      { mode: 0o600 },
    ),
  );

  const authProcess = localAuthService.process(ports);
  const stripeProcess = stripeEmulatorService.process(ports);

  /** The issuer's own command, with its seed and key files moved into `directory`. */
  const authArgs = authProcess.args.map((arg, index, args) => {
    if (args[index - 1] === "--seed") return file("staff.json");

    return args[index - 1] === "--key" ? file("auth-key.pem") : arg;
  });

  yield* group.start({
    name: localAuthService.name,
    command: authProcess.command,
    args: authArgs,
    env: { ...isolatedEnv(), ...authProcess.env },
    cwd: ROOT,
  });
  yield* group.start({
    name: stripeEmulatorService.name,
    command: stripeProcess.command,
    args: stripeProcess.args,
    env: {
      ...isolatedEnv(),
      ...stripeProcess.env,
      [STRIPE_EMULATOR_STATE_FILE_ENV]: stripeStateFile,
      [STRIPE_EMULATOR_WEBHOOK_PORT_ENV]: String(portOf(ports, WEBHOOK_LINE)),
    },
    cwd: ROOT,
  });

  /** The build reads these to put them into the page, and its server reads them again when it starts. */
  const appEnv = {
    ...isolatedEnv(),
    ...appService.viteEnv?.(ports),
    VITE_CONVEX_URL: convexUrl,
    VITE_CONVEX_SITE_URL: siteUrl,
    VITE_SENTRY_DSN: "",
    HUIA_VITE_CACHE_DIR: VITE_CACHE_DIR,
  };

  /** The crowd meets the app as it is deployed: minified, rendered on the server once, and without the dev server's module graph. */
  yield* run("Building the app", VITE_PLUS, ["build", ".", "--outDir", BUILD_DIR], appEnv);
  yield* group.start({
    name: appService.name,
    command: VITE_PLUS,
    args: [
      "preview",
      "--outDir",
      BUILD_DIR,
      "--port",
      String(portOf(ports, appService.name)),
      "--strictPort",
      /** Visitors connect from several IPv4 loopback addresses, and `localhost` alone may mean only IPv6. */
      "--host",
      LOOPBACK_HOST,
    ],
    env: appEnv,
    cwd: ROOT,
  });

  const admin = { email: "ada@example.org", password: randomBytes(12).toString("hex") };

  /** The documented first step of a self-hosted install: publish the functions, then create the first admin. */
  const publish = Effect.gen(function* () {
    const target = ["--env-file", envFile];

    yield* run("Publishing the Convex functions", CONVEX_BIN, [
      "deploy",
      ...target,
      "--codegen",
      "disable",
      "--typecheck",
      "disable",
      "-y",
    ]);
    yield* run("Creating the first admin", CONVEX_BIN, [
      "run",
      ...target,
      "setup:createAdmin",
      JSON.stringify({ ...admin, name: "Ada Admin" }),
    ]);
  });

  yield* Effect.all(
    [
      publish,
      waitUntilReady("The app", appUrl),
      waitUntilReady("The sign-in issuer", localAuthService.readyUrl(ports)),
      waitUntilReady("The Stripe emulator", stripeEmulatorService.readyUrl(ports)),
    ],
    { concurrency: "unbounded", discard: true },
  );
  yield* Console.log(`app ${appUrl}, Convex ${convexUrl}`);

  const services: EventDayServices = {
    appUrl,
    convexUrl,
    siteUrl,
    stripeUrl,
    stripeStateFile,
    stripeTrouble,
    webhookDelays,
    adminKey,
    admin,
  };

  return { services, stopped: group.stopped };
});

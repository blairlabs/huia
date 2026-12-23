import path from "node:path";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Convex from "@alchemy.run/convex";
import { RemovalPolicy, Stage } from "alchemy";
import * as Output from "alchemy/Output";
import { Config, Effect } from "effect";
import { SECURITY_HEADERS } from "../../src/lib/web-server.ts";
import { AuthSecret } from "./auth-secret.ts";
import { optionalSetting, readAuthSecret, readWorkersDevName, siteName } from "./settings.ts";
import { SigningKeys } from "./signing-keys.ts";
import { WORKER_COMPATIBILITY } from "./worker-compatibility.ts";

const ROOT = path.resolve(import.meta.dirname, "../..");

/** Files whose changes push the Convex functions again. */
const BACKEND_FILES = ["convex/**", "shared/**", "patches/**", "convex.json", "package.json"];

/** Files whose changes build and upload the Worker again. */
const WEB_FILES = [
  "src/**",
  "shared/**",
  "convex/_generated/**",
  "public/**",
  "patches/**",
  "package.json",
  "tsconfig.json",
  "vite.config.ts",
];

/** Static files skip the Worker, so Cloudflare adds the headers itself. */
const ASSET_HEADERS = [
  "/*",
  ...Object.entries(SECURITY_HEADERS).map(([name, value]) => `  ${name}: ${value}`),
  "/assets/*",
  "  Cache-Control: public, max-age=31536000, immutable",
  "",
].join("\n");

/**
 * Huia on Convex Cloud and Cloudflare Workers. Each step waits for the one before it, so a new web
 * server never runs against an old backend: deployment, functions, signing keys, Worker.
 *
 * The database and the auth secrets are protected: a plan that would delete or replace one is refused
 * before anything changes. `HUIA_DISPOSABLE_STAGE` lifts that for the one stage it names, so a value
 * left in `.env` cannot expose another stage.
 *
 * @returns The site's address and its Convex dashboard, or `SiteSettingsError` before anything is created.
 */
export const huiaStack = Effect.gen(function* () {
  const stage = yield* Stage;
  const name = yield* siteName(stage);
  const suppliedAuthSecret = yield* readAuthSecret("BETTER_AUTH_SECRET");
  const suppliedProxySecret = yield* readAuthSecret("AUTH_PROXY_SECRET");
  const resendApiKey = yield* optionalSetting("RESEND_API_KEY");
  const emailFrom = yield* optionalSetting("EMAIL_FROM");

  const disposableStage = yield* Config.String("HUIA_DISPOSABLE_STAGE").pipe(
    Config.withDefault(""),
  );

  const appUrl = `https://${name}.${yield* readWorkersDevName}.workers.dev`;

  const disposable = disposableStage === stage;
  const irreplaceable = disposable ? RemovalPolicy.destroy() : RemovalPolicy.protect();

  const project = yield* Convex.Project("Project", { name }).pipe(irreplaceable);

  const deployment = yield* Convex.Deployment("Backend", {
    project,
    type: "prod",
    deletionProtection: !disposable,
  }).pipe(irreplaceable);

  const authSecret = yield* AuthSecret("AuthSecret", {
    variable: "BETTER_AUTH_SECRET",
    supplied: suppliedAuthSecret,
    deploymentUrl: deployment.url,
  }).pipe(irreplaceable);

  const proxySecret = yield* AuthSecret("ProxySecret", {
    variable: "AUTH_PROXY_SECRET",
    supplied: suppliedProxySecret,
    deploymentUrl: deployment.url,
  }).pipe(irreplaceable);

  /** Removing the functions would also remove the secrets they hold on Convex. */
  const functions = yield* Convex.Functions("Functions", {
    deployment: { deploymentName: deployment.deploymentName, url: deployment.url },
    rootDir: ROOT,
    memo: { include: BACKEND_FILES, lockfile: true },
    env: {
      APP_URL: appUrl,
      BETTER_AUTH_SECRET: authSecret.text,
      AUTH_PROXY_SECRET: proxySecret.text,
      ...(resendApiKey ? { RESEND_API_KEY: resendApiKey } : null),
      ...(emailFrom ? { EMAIL_FROM: emailFrom } : null),
    },
  }).pipe(irreplaceable);

  const signingKeys = yield* SigningKeys("SigningKeys", {
    deploymentName: deployment.deploymentName,
    url: functions.url,
  });

  yield* Cloudflare.Website.Vite("Web", {
    name,
    main: "src/worker.ts",
    rootDir: ROOT,
    memo: { include: WEB_FILES, lockfile: true },
    compatibility: WORKER_COMPATIBILITY,
    workersDev: { enabled: true, previewsEnabled: false },
    assets: { headers: ASSET_HEADERS },
    /** Cloudflare's own request logs hold full URLs, and a ticket URL is a credential. */
    observability: { enabled: true, logs: { enabled: true, invocationLogs: false } },
    env: {
      VITE_APP_URL: appUrl,
      VITE_CONVEX_URL: signingKeys.url,
      VITE_CONVEX_SITE_URL: deployment.siteUrl,
      HUIA_AUTH_PROXY_SECRET: proxySecret.text,
    },
  });

  return {
    url: appUrl,
    convexDashboard: Output.map(
      deployment.deploymentName,
      (deploymentName) => `https://dashboard.convex.dev/d/${deploymentName}`,
    ),
  };
});

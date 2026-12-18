/// <reference types="node" />
import { randomBytes } from "node:crypto";
import { MIN_AUTH_SECRET_LENGTH } from "../../../shared/auth.ts";
import {
  convex,
  deployBackend,
  readConvexEnv,
  readDeploymentUrls,
  readLatestJwks,
  setConvexEnv,
} from "../convex.ts";
import { ask } from "../prompt.ts";
import { stripAnsi } from "../run.ts";
import { readSetting, requireSetting, updateSettings } from "../settings.ts";

const CONVEX_SIGN_UP_URL = "https://dashboard.convex.dev";

function hostLabel(): string {
  return (process.env.HUIA_HOST_NAME ?? "server").replaceAll(/[^\w-]/g, "-");
}

async function createProject(): Promise<string> {
  const saved = readSetting("CONVEX_PROJECT");

  if (saved) return saved;

  const name = await ask("Name for the Convex project", "huia");
  const result = await convex(["project", "create", name]);
  const created = /Created project (\S+) in team (\S+?),/.exec(stripAnsi(result.stderr));

  if (result.code !== 0 || !created) throw new Error("Convex could not create the project.");

  const project = `${created[2]}:${created[1]}`;
  updateSettings({ CONVEX_PROJECT: project });

  return project;
}

async function createProductionDeployment(project: string): Promise<string> {
  const deployment = `${project}:production`;

  if (readSetting("CONVEX_DEPLOYMENT_CREATED") === deployment) return deployment;

  const created = await convex(["deployment", "create", deployment, "--type", "prod", "--default"]);

  if (created.code !== 0) throw new Error(`Convex could not create ${deployment}.`);

  updateSettings({ CONVEX_DEPLOYMENT_CREATED: deployment });

  return deployment;
}

/** Authenticates with Convex Cloud, ensures the project and production deployment exist, and saves `CONVEX_DEPLOY_KEY`. */
export async function convexStep(): Promise<void> {
  console.log(`
Huia keeps its data in Convex Cloud. The free plan is enough for one organisation.
Sign in, or create an account, when the Convex CLI shows a link: ${CONVEX_SIGN_UP_URL}
`);

  const login = await convex(["login", "--device-name", `huia-${hostLabel()}`, "--no-open"]);

  if (login.code !== 0) throw new Error("Convex sign-in did not finish.");

  const deployment = await createProductionDeployment(await createProject());

  const token = await convex(
    ["deployment", "token", "create", `huia-${hostLabel()}`, "--deployment", deployment],
    { capture: true },
  );

  const deployKey = token.stdout.trim().split("\n").at(-1) ?? "";

  if (token.code !== 0 || !deployKey.startsWith("prod:")) {
    throw new Error("Convex did not return a production deploy key.");
  }

  updateSettings({ CONVEX_DEPLOY_KEY: deployKey });
}

async function strongSecret(deployKey: string, name: string): Promise<string> {
  const existing = await readConvexEnv(deployKey, name);

  return existing.length >= MIN_AUTH_SECRET_LENGTH ? existing : randomBytes(32).toString("hex");
}

/** Configures backend auth secrets, deploys Convex functions, backfills `JWKS` if unset, and saves deployment URLs. */
export async function backendStep(): Promise<void> {
  const deployKey = requireSetting("CONVEX_DEPLOY_KEY");

  const authSecret = await strongSecret(deployKey, "BETTER_AUTH_SECRET");
  const proxySecret = await strongSecret(deployKey, "AUTH_PROXY_SECRET");

  await setConvexEnv(deployKey, {
    APP_URL: requireSetting("HUIA_APP_URL"),
    BETTER_AUTH_SECRET: authSecret,
    AUTH_PROXY_SECRET: proxySecret,
  });
  updateSettings({ AUTH_PROXY_SECRET: proxySecret });

  await deployBackend(deployKey);

  if (!(await readConvexEnv(deployKey, "JWKS"))) {
    await setConvexEnv(deployKey, { JWKS: await readLatestJwks(deployKey) });
  }

  const urls = await readDeploymentUrls(deployKey);
  updateSettings({ CONVEX_URL: urls.cloudUrl, CONVEX_SITE_URL: urls.siteUrl });
}

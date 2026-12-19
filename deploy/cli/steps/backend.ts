/// <reference types="node" />
import { randomBytes } from "node:crypto";
import { Result } from "effect";
import { MIN_AUTH_SECRET_LENGTH } from "../../../shared/auth.ts";
import {
  convex,
  deployBackend,
  readConvexEnv,
  readDeploymentUrls,
  readLatestJwks,
  setConvexEnv,
} from "../convex.ts";
import type { DeployCliError } from "../errors.ts";
import { ask } from "../prompt.ts";
import { stripAnsi } from "../run.ts";
import { readSetting, requireSetting, updateSettings } from "../settings.ts";

const CONVEX_SIGN_UP_URL = "https://dashboard.convex.dev";

function hostLabel(): string {
  return (process.env.HUIA_HOST_NAME ?? "server").replaceAll(/[^\w-]/g, "-");
}

async function createProject(): Promise<Result.Result<string, DeployCliError>> {
  const saved = readSetting("CONVEX_PROJECT");

  if (Result.isFailure(saved)) return Result.fail(saved.failure);

  if (saved.success) return Result.succeed(saved.success);

  const name = await ask("Name for the Convex project", "huia");
  const result = await convex(["project", "create", name]);
  const created = /Created project (\S+) in team (\S+?),/.exec(stripAnsi(result.stderr));

  if (result.code !== 0 || !created) throw new Error("Convex could not create the project.");

  const project = `${created[2]}:${created[1]}`;

  return Result.map(updateSettings({ CONVEX_PROJECT: project }), () => project);
}

async function createProductionDeployment(
  project: string,
): Promise<Result.Result<string, DeployCliError>> {
  const deployment = `${project}:production`;
  const saved = readSetting("CONVEX_DEPLOYMENT_CREATED");

  if (Result.isFailure(saved)) return Result.fail(saved.failure);

  if (saved.success === deployment) return Result.succeed(deployment);

  const created = await convex(["deployment", "create", deployment, "--type", "prod", "--default"]);

  if (created.code !== 0) throw new Error(`Convex could not create ${deployment}.`);

  return Result.map(updateSettings({ CONVEX_DEPLOYMENT_CREATED: deployment }), () => deployment);
}

/**
 * Authenticates with Convex Cloud, ensures the project and production deployment exist, and saves `CONVEX_DEPLOY_KEY`.
 *
 * @returns Nothing on success, or a `DeployCliError` when a setting or file the step needs is missing or cannot be read or written.
 */
export async function convexStep(): Promise<Result.Result<void, DeployCliError>> {
  console.log(`
Huia keeps its data in Convex Cloud. The free plan is enough for one organisation.
Sign in, or create an account, when the Convex CLI shows a link: ${CONVEX_SIGN_UP_URL}
`);

  const login = await convex(["login", "--device-name", `huia-${hostLabel()}`, "--no-open"]);

  if (login.code !== 0) throw new Error("Convex sign-in did not finish.");

  const project = await createProject();

  if (Result.isFailure(project)) return Result.fail(project.failure);

  const deployment = await createProductionDeployment(project.success);

  if (Result.isFailure(deployment)) return Result.fail(deployment.failure);

  const token = await convex(
    ["deployment", "token", "create", `huia-${hostLabel()}`, "--deployment", deployment.success],
    { capture: true },
  );

  const deployKey = token.stdout.trim().split("\n").at(-1) ?? "";

  if (token.code !== 0 || !deployKey.startsWith("prod:")) {
    throw new Error("Convex did not return a production deploy key.");
  }

  return updateSettings({ CONVEX_DEPLOY_KEY: deployKey });
}

async function strongSecret(deployKey: string, name: string): Promise<string> {
  const existing = await readConvexEnv(deployKey, name);

  return existing.length >= MIN_AUTH_SECRET_LENGTH ? existing : randomBytes(32).toString("hex");
}

/**
 * Configures backend auth secrets, deploys Convex functions, backfills `JWKS` if unset, and saves deployment URLs.
 *
 * @returns Nothing on success, or a `DeployCliError` when a setting or file the step needs is missing or cannot be read or written.
 */
export async function backendStep(): Promise<Result.Result<void, DeployCliError>> {
  const settings = Result.all({
    deployKey: requireSetting("CONVEX_DEPLOY_KEY"),
    appUrl: requireSetting("HUIA_APP_URL"),
  });

  if (Result.isFailure(settings)) return Result.fail(settings.failure);

  const { deployKey, appUrl } = settings.success;

  const authSecret = await strongSecret(deployKey, "BETTER_AUTH_SECRET");
  const proxySecret = await strongSecret(deployKey, "AUTH_PROXY_SECRET");

  const envSet = await setConvexEnv(deployKey, {
    APP_URL: appUrl,
    BETTER_AUTH_SECRET: authSecret,
    AUTH_PROXY_SECRET: proxySecret,
  });

  if (Result.isFailure(envSet)) return Result.fail(envSet.failure);

  const saved = updateSettings({ AUTH_PROXY_SECRET: proxySecret });

  if (Result.isFailure(saved)) return saved;

  await deployBackend(deployKey);

  if (!(await readConvexEnv(deployKey, "JWKS"))) {
    const backfilled = await setConvexEnv(deployKey, { JWKS: await readLatestJwks(deployKey) });

    if (Result.isFailure(backfilled)) return Result.fail(backfilled.failure);
  }

  const urls = await readDeploymentUrls(deployKey);

  return updateSettings({ CONVEX_URL: urls.cloudUrl, CONVEX_SITE_URL: urls.siteUrl });
}

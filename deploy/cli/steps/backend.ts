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
import { ConvexSetupError } from "../errors.ts";
import type { CommandError, DeployCliError } from "../errors.ts";
import { ask } from "../prompt.ts";
import { stripAnsi } from "../run.ts";
import { readSetting, requireSetting, updateSettings } from "../settings.ts";

const CONVEX_SIGN_UP_URL = "https://dashboard.convex.dev";

function hostLabel(): string {
  return (process.env.HUIA_HOST_NAME ?? "server").replaceAll(/[^\w-]/g, "-");
}

function convexFailure(
  operation: ConvexSetupError["operation"],
  exitCode: number,
  summary: string,
): Result.Result<never, ConvexSetupError> {
  return Result.fail(
    new ConvexSetupError({
      operation,
      reason: exitCode === 0 ? "UnexpectedOutput" : "NonZeroExit",
      exitCode,
      message: `${summary} Read the Convex output above, then run huia setup convex again.`,
    }),
  );
}

async function createProject(): Promise<Result.Result<string, DeployCliError>> {
  const saved = readSetting("CONVEX_PROJECT");

  if (Result.isFailure(saved)) return Result.fail(saved.failure);

  if (saved.success) return Result.succeed(saved.success);

  const name = await ask("Name for the Convex project", "huia");

  if (Result.isFailure(name)) return Result.fail(name.failure);

  const result = await convex(["project", "create", name.success]);

  if (Result.isFailure(result)) return Result.fail(result.failure);

  const created = /Created project (\S+) in team (\S+?),/.exec(stripAnsi(result.success.stderr));

  if (result.success.code !== 0 || !created) {
    return convexFailure(
      "createProject",
      result.success.code,
      "Convex could not create the project.",
    );
  }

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

  if (Result.isFailure(created)) return Result.fail(created.failure);

  if (created.success.code !== 0) {
    return convexFailure(
      "createDeployment",
      created.success.code,
      `Convex could not create ${deployment}.`,
    );
  }

  return Result.map(updateSettings({ CONVEX_DEPLOYMENT_CREATED: deployment }), () => deployment);
}

/**
 * Authenticates with Convex Cloud, ensures the project and production deployment exist, and saves `CONVEX_DEPLOY_KEY`.
 *
 * @returns Nothing on success, or a `DeployCliError` when input ends, a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export async function convexStep(): Promise<Result.Result<void, DeployCliError>> {
  console.log(`
Huia keeps its data in Convex Cloud. The free plan is enough for one organisation.
Sign in, or create an account, when the Convex CLI shows a link: ${CONVEX_SIGN_UP_URL}
`);

  const login = await convex(["login", "--device-name", `huia-${hostLabel()}`, "--no-open"]);

  if (Result.isFailure(login)) return Result.fail(login.failure);

  if (login.success.code !== 0) {
    return convexFailure("login", login.success.code, "Convex sign-in did not finish.");
  }

  const project = await createProject();

  if (Result.isFailure(project)) return Result.fail(project.failure);

  const deployment = await createProductionDeployment(project.success);

  if (Result.isFailure(deployment)) return Result.fail(deployment.failure);

  const token = await convex(
    ["deployment", "token", "create", `huia-${hostLabel()}`, "--deployment", deployment.success],
    { capture: true },
  );

  if (Result.isFailure(token)) return Result.fail(token.failure);

  const deployKey = token.success.stdout.trim().split("\n").at(-1) ?? "";

  if (token.success.code !== 0 || !deployKey.startsWith("prod:")) {
    return convexFailure(
      "createDeployKey",
      token.success.code,
      "Convex did not return a production deploy key.",
    );
  }

  return updateSettings({ CONVEX_DEPLOY_KEY: deployKey });
}

async function strongSecret(
  deployKey: string,
  name: string,
): Promise<Result.Result<string, CommandError>> {
  return Result.map(await readConvexEnv(deployKey, name), (existing) =>
    existing.length >= MIN_AUTH_SECRET_LENGTH ? existing : randomBytes(32).toString("hex"),
  );
}

/**
 * Configures backend auth secrets, deploys Convex functions, backfills `JWKS` if unset, and saves deployment URLs.
 *
 * @returns Nothing on success, or a `DeployCliError` when input ends, a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export async function backendStep(): Promise<Result.Result<void, DeployCliError>> {
  const settings = Result.all({
    deployKey: requireSetting("CONVEX_DEPLOY_KEY"),
    appUrl: requireSetting("HUIA_APP_URL"),
  });

  if (Result.isFailure(settings)) return Result.fail(settings.failure);

  const { deployKey, appUrl } = settings.success;

  const authSecret = await strongSecret(deployKey, "BETTER_AUTH_SECRET");

  if (Result.isFailure(authSecret)) return Result.fail(authSecret.failure);

  const proxySecret = await strongSecret(deployKey, "AUTH_PROXY_SECRET");

  if (Result.isFailure(proxySecret)) return Result.fail(proxySecret.failure);

  const envSet = await setConvexEnv(deployKey, {
    APP_URL: appUrl,
    BETTER_AUTH_SECRET: authSecret.success,
    AUTH_PROXY_SECRET: proxySecret.success,
  });

  if (Result.isFailure(envSet)) return Result.fail(envSet.failure);

  const saved = updateSettings({ AUTH_PROXY_SECRET: proxySecret.success });

  if (Result.isFailure(saved)) return saved;

  const deployed = await deployBackend(deployKey);

  if (Result.isFailure(deployed)) return deployed;

  const jwks = await readConvexEnv(deployKey, "JWKS");

  if (Result.isFailure(jwks)) return Result.fail(jwks.failure);

  if (!jwks.success) {
    const latest = await readLatestJwks(deployKey);

    if (Result.isFailure(latest)) return Result.fail(latest.failure);

    const backfilled = await setConvexEnv(deployKey, { JWKS: latest.success });

    if (Result.isFailure(backfilled)) return Result.fail(backfilled.failure);
  }

  const urls = await readDeploymentUrls(deployKey);

  if (Result.isFailure(urls)) return Result.fail(urls.failure);

  return updateSettings({
    CONVEX_URL: urls.success.cloudUrl,
    CONVEX_SITE_URL: urls.success.siteUrl,
  });
}

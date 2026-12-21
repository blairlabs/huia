/// <reference types="node" />
import { randomBytes } from "node:crypto";
import { Console, Effect } from "effect";
import { Prompt } from "effect/cli";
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
): Effect.Effect<never, ConvexSetupError> {
  return Effect.fail(
    new ConvexSetupError({
      operation,
      reason: exitCode === 0 ? "UnexpectedOutput" : "NonZeroExit",
      exitCode,
      message: `${summary} Read the Convex output above, then run huia setup convex again.`,
    }),
  );
}

const createProject = Effect.gen(function* () {
  const saved = yield* readSetting("CONVEX_PROJECT");

  if (saved) return saved;

  const name =
    (yield* Prompt.String({ message: "Name for the Convex project", default: "huia" })).trim() ||
    "huia";

  const result = yield* convex(["project", "create", name]);
  const created = /Created project (\S+) in team (\S+?),/.exec(stripAnsi(result.stderr));

  if (result.code !== 0 || !created) {
    return yield* convexFailure(
      "createProject",
      result.code,
      "Convex could not create the project.",
    );
  }

  const project = `${created[2]}:${created[1]}`;

  yield* updateSettings({ CONVEX_PROJECT: project });

  return project;
});

const createProductionDeployment = Effect.fn(function* (project: string) {
  const deployment = `${project}:production`;

  if ((yield* readSetting("CONVEX_DEPLOYMENT_CREATED")) === deployment) return deployment;

  const created = yield* convex([
    "deployment",
    "create",
    deployment,
    "--type",
    "prod",
    "--default",
  ]);

  if (created.code !== 0) {
    return yield* convexFailure(
      "createDeployment",
      created.code,
      `Convex could not create ${deployment}.`,
    );
  }

  yield* updateSettings({ CONVEX_DEPLOYMENT_CREATED: deployment });

  return deployment;
});

/**
 * Authenticates with Convex Cloud, ensures the project and production deployment exist, and saves `CONVEX_DEPLOY_KEY`.
 *
 * @returns Nothing on success, or a `DeployCliError` when a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export const convexStep = Effect.gen(function* () {
  yield* Console.log(`
Huia keeps its data in Convex Cloud. The free plan is enough for one organisation.
Sign in, or create an account, when the Convex CLI shows a link: ${CONVEX_SIGN_UP_URL}
`);

  const login = yield* convex(["login", "--device-name", `huia-${hostLabel()}`, "--no-open"]);

  if (login.code !== 0) {
    return yield* convexFailure("login", login.code, "Convex sign-in did not finish.");
  }

  const project = yield* createProject;
  const deployment = yield* createProductionDeployment(project);

  const token = yield* convex(
    ["deployment", "token", "create", `huia-${hostLabel()}`, "--deployment", deployment],
    { capture: true },
  );

  const deployKey = token.stdout.trim().split("\n").at(-1) ?? "";

  if (token.code !== 0 || !deployKey.startsWith("prod:")) {
    return yield* convexFailure(
      "createDeployKey",
      token.code,
      "Convex did not return a production deploy key.",
    );
  }

  yield* updateSettings({ CONVEX_DEPLOY_KEY: deployKey });
});

const strongSecret = Effect.fn(function* (deployKey: string, name: string) {
  const existing = yield* readConvexEnv(deployKey, name);

  return existing.length >= MIN_AUTH_SECRET_LENGTH ? existing : randomBytes(32).toString("hex");
});

/**
 * Configures backend auth secrets, deploys Convex functions, backfills `JWKS` if unset, and saves deployment URLs.
 *
 * @returns Nothing on success, or a `DeployCliError` when a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export const backendStep = Effect.gen(function* () {
  const { deployKey, appUrl } = yield* Effect.all({
    deployKey: requireSetting("CONVEX_DEPLOY_KEY"),
    appUrl: requireSetting("HUIA_APP_URL"),
  });

  const authSecret = yield* strongSecret(deployKey, "BETTER_AUTH_SECRET");
  const proxySecret = yield* strongSecret(deployKey, "AUTH_PROXY_SECRET");

  yield* setConvexEnv(deployKey, {
    APP_URL: appUrl,
    BETTER_AUTH_SECRET: authSecret,
    AUTH_PROXY_SECRET: proxySecret,
  });
  yield* updateSettings({ AUTH_PROXY_SECRET: proxySecret });
  yield* deployBackend(deployKey);

  if (!(yield* readConvexEnv(deployKey, "JWKS"))) {
    yield* setConvexEnv(deployKey, { JWKS: yield* readLatestJwks(deployKey) });
  }

  const urls = yield* readDeploymentUrls(deployKey);

  yield* updateSettings({ CONVEX_URL: urls.cloudUrl, CONVEX_SITE_URL: urls.siteUrl });
});

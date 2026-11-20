/// <reference types="node" />
import { randomBytes } from "node:crypto";
import {
  convex,
  deployBackend,
  readConvexEnv,
  readDeploymentUrls,
  setConvexEnv,
} from "../convex.ts";
import { ask } from "../prompt.ts";
import { stripAnsi } from "../run.ts";
import { requireSetting, updateSettings } from "../settings.ts";

const CONVEX_SIGN_UP_URL = "https://dashboard.convex.dev";

function hostLabel(): string {
  return (process.env.HUIA_HOST_NAME ?? "server").replaceAll(/[^\w-]/g, "-");
}

async function createProject(): Promise<{ team: string; project: string }> {
  const name = await ask("Name for the Convex project", "huia");
  const result = await convex(["project", "create", name]);
  const created = /Created project (\S+) in team (\S+?),/.exec(stripAnsi(result.stderr));

  if (result.code !== 0 || !created) throw new Error("Convex could not create the project.");

  return { project: created[1], team: created[2] };
}

export async function convexStep(): Promise<void> {
  console.log(`
Huia keeps its data in Convex Cloud. The free plan is enough for one organisation.
Sign in, or create an account, when the Convex CLI shows a link: ${CONVEX_SIGN_UP_URL}
`);

  const login = await convex(["login", "--device-name", `huia-${hostLabel()}`, "--no-open"]);

  if (login.code !== 0) throw new Error("Convex sign-in did not finish.");

  const { team, project } = await createProject();
  const deployment = `${team}:${project}:production`;

  const created = await convex(["deployment", "create", deployment, "--type", "prod", "--default"]);

  if (created.code !== 0) throw new Error(`Convex could not create ${deployment}.`);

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

export async function backendStep(): Promise<void> {
  const deployKey = requireSetting("CONVEX_DEPLOY_KEY");
  const appUrl = requireSetting("HUIA_APP_URL");

  await deployBackend(deployKey);
  const urls = await readDeploymentUrls(deployKey);
  updateSettings({ CONVEX_URL: urls.cloudUrl, CONVEX_SITE_URL: urls.siteUrl });

  await setConvexEnv(deployKey, "APP_URL", appUrl);

  if (!(await readConvexEnv(deployKey, "BETTER_AUTH_SECRET"))) {
    await setConvexEnv(deployKey, "BETTER_AUTH_SECRET", randomBytes(32).toString("base64url"));
  }
}

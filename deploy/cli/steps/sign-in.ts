/// <reference types="node" />
import { Result } from "effect";
import { setConvexEnv } from "../convex.ts";
import type { DeployCliError } from "../errors.ts";
import { ask, askRequired, askSecret, confirm } from "../prompt.ts";
import { requireSetting } from "../settings.ts";

const AUTHENTIK_GUIDE_URL = "https://docs.goauthentik.io/add-secure-apps/providers/oauth2/";

const AUTHENTIK_VERIFY_URL =
  "https://docs.goauthentik.io/add-secure-apps/providers/oauth2/verify-email-address";

async function checkDiscovery(issuer: string): Promise<boolean> {
  const base = issuer.endsWith("/") ? issuer : `${issuer}/`;

  if (!URL.canParse(base) || !base.startsWith("https://")) {
    console.log("Enter the full issuer URL, starting with https://");

    return false;
  }

  const url = new URL(".well-known/openid-configuration", base);

  const ok = await fetch(url, { signal: AbortSignal.timeout(10_000) }).then(
    (response) => response.ok,
    () => false,
  );

  if (!ok) console.log(`Could not load ${url}. Check the issuer URL.`);

  return ok;
}

/**
 * Optionally configures an HTTPS OIDC identity provider for Admin and Access sign-in via Convex environment variables.
 *
 * @returns Nothing on success, or a `DeployCliError` when input ends, a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export async function signInStep(): Promise<Result.Result<void, DeployCliError>> {
  const appUrl = requireSetting("HUIA_APP_URL");

  if (Result.isFailure(appUrl)) return Result.fail(appUrl.failure);

  console.log(`
Admins can also sign in through your organisation's identity provider, such as Authentik,
Keycloak or Google Workspace, over OpenID Connect. Skip this to use passwords only.
You can add it later with: huia setup sign-in
`);

  const connect = await confirm("Connect an identity provider now?", false);

  if (Result.isFailure(connect)) return Result.fail(connect.failure);

  if (!connect.success) return Result.void;

  console.log(`
In your provider, create an OAuth2/OpenID application for Huia:

  Redirect URI   ${appUrl.success}/api/auth/callback/oidc
  Scopes         openid, profile, email
  Client type    Confidential (recommended) or public

Huia links a provider account to an Admin only when the provider says the email is
verified. Authentik sends email_verified as false unless you add a scope mapping for it:
${AUTHENTIK_VERIFY_URL}

Authentik's guide: ${AUTHENTIK_GUIDE_URL}
A verified email from the provider signs in to the Admin with that email. Anyone else who
signs in waits on a holding screen until an Admin grants access.
`);

  let issuer = "";

  do {
    const entered = await askRequired(
      "Issuer URL, for example https://sso.example.org/application/o/huia/",
    );

    if (Result.isFailure(entered)) return Result.fail(entered.failure);

    issuer = entered.success;
  } while (!(await checkDiscovery(issuer)));

  const clientId = await askRequired("Client ID");

  if (Result.isFailure(clientId)) return Result.fail(clientId.failure);

  const clientSecret = await askSecret("Client secret (leave blank for a public client)");

  if (Result.isFailure(clientSecret)) return Result.fail(clientSecret.failure);

  const name = await ask('Name on the sign-in button, as in "Continue with <name>"', "SSO");

  if (Result.isFailure(name)) return Result.fail(name.failure);

  const deployKey = requireSetting("CONVEX_DEPLOY_KEY");

  if (Result.isFailure(deployKey)) return Result.fail(deployKey.failure);

  const saved = await setConvexEnv(deployKey.success, {
    OIDC_ISSUER: issuer,
    OIDC_CLIENT_ID: clientId.success,
    OIDC_CLIENT_SECRET: clientSecret.success,
    OIDC_NAME: name.success,
  });

  if (Result.isFailure(saved)) return Result.fail(saved.failure);

  console.log(`The sign-in page now shows "Continue with ${name.success}".`);

  return Result.void;
}

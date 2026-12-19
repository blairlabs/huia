/// <reference types="node" />
import { Result } from "effect";
import { setConvexEnv } from "../convex.ts";
import { OidcDiscoveryError } from "../errors.ts";
import type { DeployCliError } from "../errors.ts";
import { fetchStatus } from "../http.ts";
import { ask, askRequired, askSecret, confirm } from "../prompt.ts";
import { requireSetting } from "../settings.ts";

const AUTHENTIK_GUIDE_URL = "https://docs.goauthentik.io/add-secure-apps/providers/oauth2/";

const AUTHENTIK_VERIFY_URL =
  "https://docs.goauthentik.io/add-secure-apps/providers/oauth2/verify-email-address";

function hasCredentials(url: URL): boolean {
  return url.username !== "" || url.password !== "";
}

async function checkDiscovery(issuer: string): Promise<Result.Result<void, OidcDiscoveryError>> {
  const base = issuer.endsWith("/") ? issuer : `${issuer}/`;

  if (!URL.canParse(base) || !base.startsWith("https://") || hasCredentials(new URL(base))) {
    return Result.fail(
      new OidcDiscoveryError({
        operation: "checkDiscovery",
        reason: "InvalidIssuer",
        issuer,
        message: "Enter the full issuer URL, starting with https://",
        cause: null,
      }),
    );
  }

  const url = new URL(".well-known/openid-configuration", base);
  const answer = await fetchStatus(url, { signal: AbortSignal.timeout(10_000) });

  if (Result.isSuccess(answer) && answer.success.ok) return Result.void;

  return Result.fail(
    new OidcDiscoveryError({
      operation: "checkDiscovery",
      reason: Result.isFailure(answer) ? "Unreachable" : "BadStatus",
      issuer,
      message: `Could not load ${url}. Check the issuer URL.`,
      cause: Result.isFailure(answer) ? answer.failure : answer.success,
    }),
  );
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

Huia links a provider account to an admin only when the provider says the email is
verified. Authentik sends email_verified as false unless you add a scope mapping for it:
${AUTHENTIK_VERIFY_URL}

Authentik's guide: ${AUTHENTIK_GUIDE_URL}
A verified email from the provider signs in to the admin with that email. Anyone else who
signs in waits on a holding screen until an admin grants access.
`);

  let issuer = "";

  while (!issuer) {
    const entered = await askRequired(
      "Issuer URL, for example https://sso.example.org/application/o/huia/",
    );

    if (Result.isFailure(entered)) return Result.fail(entered.failure);

    const discovery = await checkDiscovery(entered.success);

    if (Result.isSuccess(discovery)) issuer = entered.success;
    else console.log(discovery.failure.message);
  }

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

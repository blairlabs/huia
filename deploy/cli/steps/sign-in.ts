import { Console, Effect, Redacted, Result } from "effect";
import { Prompt } from "effect/cli";
import { requiredAnswer } from "../answers.ts";
import { setConvexEnv } from "../convex.ts";
import { OidcDiscoveryError } from "../errors.ts";
import { fetchStatus } from "../http.ts";
import { requireSetting } from "../settings.ts";

const AUTHENTIK_GUIDE_URL = "https://docs.goauthentik.io/add-secure-apps/providers/oauth2/";

const AUTHENTIK_VERIFY_URL =
  "https://docs.goauthentik.io/add-secure-apps/providers/oauth2/verify-email-address";

function hasCredentials(url: URL): boolean {
  return url.username !== "" || url.password !== "";
}

const checkDiscovery = Effect.fn(function* (issuer: string) {
  const base = issuer.endsWith("/") ? issuer : `${issuer}/`;

  if (!URL.canParse(base) || !base.startsWith("https://") || hasCredentials(new URL(base))) {
    return yield* Effect.fail(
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
  const answer = yield* Effect.result(fetchStatus(url, { signal: AbortSignal.timeout(10_000) }));

  if (Result.isSuccess(answer) && answer.success.ok) return;

  return yield* Effect.fail(
    new OidcDiscoveryError({
      operation: "checkDiscovery",
      reason: Result.isFailure(answer) ? "Unreachable" : "BadStatus",
      issuer,
      message: `Could not load ${url}. Check the issuer URL.`,
      cause: Result.isFailure(answer) ? answer.failure : answer.success,
    }),
  );
});

/**
 * Optionally configures an HTTPS OIDC identity provider for Admin and Access sign-in via Convex environment variables.
 *
 * @returns Nothing on success, or a `DeployCliError` when a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export const signInStep = Effect.gen(function* () {
  const appUrl = yield* requireSetting("HUIA_APP_URL");

  yield* Console.log(`
Admins can also sign in through your organisation's identity provider, such as Authentik,
Keycloak or Google Workspace, over OpenID Connect. Skip this to use passwords only.
You can add it later with: huia setup sign-in
`);

  const connect = yield* Prompt.Confirm({
    message: "Connect an identity provider now?",
    initial: false,
  });

  if (!connect) return;

  yield* Console.log(`
In your provider, create an OAuth2/OpenID application for Huia:

  Redirect URI   ${appUrl}/api/auth/callback/oidc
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
    const entered = yield* Prompt.String({
      message: "Issuer URL, for example https://sso.example.org/application/o/huia/",
      validate: requiredAnswer,
    });

    const discovery = yield* Effect.result(checkDiscovery(entered));

    if (Result.isSuccess(discovery)) issuer = entered;
    else yield* Console.log(discovery.failure.message);
  }

  const clientId = yield* Prompt.String({ message: "Client ID", validate: requiredAnswer });

  const clientSecret = Redacted.value(
    yield* Prompt.Password({ message: "Client secret (leave blank for a public client)" }),
  ).trim();

  const name =
    (yield* Prompt.String({
      message: 'Name on the sign-in button, as in "Continue with <name>"',
      default: "SSO",
    })).trim() || "SSO";

  const deployKey = yield* requireSetting("CONVEX_DEPLOY_KEY");

  yield* setConvexEnv(deployKey, {
    OIDC_ISSUER: issuer,
    OIDC_CLIENT_ID: clientId,
    OIDC_CLIENT_SECRET: clientSecret,
    OIDC_NAME: name,
  });
  yield* Console.log(`The sign-in page now shows "Continue with ${name}".`);
});
